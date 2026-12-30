package io.github.wwf971.fileremote.smb;

import com.hierynomus.msdtyp.AccessMask;
import com.hierynomus.msdtyp.FileTime;
import com.hierynomus.msfscc.FileAttributes;
import com.hierynomus.msfscc.fileinformation.FileAllInformation;
import com.hierynomus.msfscc.fileinformation.FileBasicInformation;
import com.hierynomus.msfscc.fileinformation.FileIdBothDirectoryInformation;
import com.hierynomus.mssmb2.SMB2CreateDisposition;
import com.hierynomus.mssmb2.SMB2ShareAccess;
import com.hierynomus.mssmb2.SMBApiException;
import com.hierynomus.smbj.share.DiskEntry;
import com.hierynomus.smbj.share.DiskShare;
import com.hierynomus.smbj.share.File;

import io.github.wwf971.capacitorcommon.drive.Drive;
import io.github.wwf971.capacitorcommon.drive.DriveRefusal;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Locale;

// A drive asked directly: a folder of a share (its root), in the session of its host (SmbHost). The app's
// own kind of drive of the engine of capacitor-common (its Drive.java says what a drive answers; the
// storage of the phone is the other kind, there): here, how each of it is asked of a share by smb requests.
public class SmbDrive extends Drive {
    interface Call<T> {
        T run(DiskShare disk) throws Exception;
    }

    final SmbHost host;
    final String share;
    final List<String> rootPartList;

    SmbDrive(String driveId, SmbHost host, String share, String root) throws DriveRefusal {
        super(driveId);
        this.host = host;
        this.share = share;
        this.rootPartList = partList(root);
    }

    // the path as the share is asked it: below the root of the drive, "\" between its names
    String full(String rel) throws DriveRefusal {
        List<String> list = new ArrayList<>(rootPartList);
        list.addAll(partList(rel));
        return String.join("\\", list);
    }

    // a share ignores the case of a name
    @Override
    public String keyOf(String rel) throws DriveRefusal {
        return ("//" + host.key() + "/" + share + "/" + full(rel).replace('\\', '/')).toLowerCase(Locale.ROOT);
    }

    @Override
    public boolean isNetwork() {
        return true;
    }

    // two shares of one disk: the disk itself copies the bytes of a file of one into a file of the other
    // (FSCTL_SRV_COPYCHUNK), so they never pass through the phone
    @Override
    public boolean isCopiedByDisk(Drive to) {
        return to instanceof SmbDrive && ((SmbDrive) to).host == host;
    }

    @Override
    public void copyByDisk(Reader in, Writer out, long offset, long length) throws Exception {
        ((Open) in).file.remoteCopyTo(offset, ((Open) out).file, offset, length);
    }

    @Override
    public boolean isSameVolume(Drive other) {
        return other instanceof SmbDrive && ((SmbDrive) other).host == host && ((SmbDrive) other).share.equalsIgnoreCase(share);
    }

    // --------------------------------------------------------------------------------- asking

    static boolean isMissing(SMBApiException error) {
        long status = error.getStatusCode();
        return status == 0xC0000034L || status == 0xC000003AL || status == 0xC000000FL || status == 0xC0000056L || status == 0xC0000033L;
    }

    static DriveRefusal refusalOf(SMBApiException error, String path) {
        long status = error.getStatusCode();
        if (isMissing(error)) return DriveRefusal.missing(path);
        if (status == 0xC0000035L) return DriveRefusal.exists(path);
        if (status == 0xC0000022L || status == 0xC00000A2L) return new DriveRefusal(DriveRefusal.CODE_REFUSED, "the account of the share may not do this (" + error.getStatus() + ")", "accessReadOnly");
        if (status == 0xC0000043L) return new DriveRefusal(DriveRefusal.CODE_NOT_READY, "the file is in use by another program", "fileBusy");
        if (status == 0xC0000101L) return DriveRefusal.bad("the folder is not empty");
        if (status == 0xC000007FL) return new DriveRefusal(DriveRefusal.CODE_LIMIT, "the disk is full", "diskFull");
        return DriveRefusal.bad("the share refused: " + error.getStatus());
    }

    @Override
    public DriveRefusal refusalOf(Exception error, String path) {
        if (error instanceof DriveRefusal) return (DriveRefusal) error;
        if (error instanceof SMBApiException) return refusalOf((SMBApiException) error, path);
        return DriveRefusal.unreached("the share //" + host.host + "/" + share + " stopped answering: " + error.getClass().getSimpleName() + (error.getMessage() == null ? "" : ": " + error.getMessage()));
    }

    // one request of the share; a session that was lost is made again, once
    <T> T ask(String path, Call<T> call) throws DriveRefusal {
        for (int attempt = 0; ; attempt += 1) {
            DiskShare disk = host.disk(share);
            try {
                return call.run(disk);
            } catch (DriveRefusal refusal) {
                throw refusal;
            } catch (SMBApiException error) {
                throw refusalOf(error, path);
            } catch (Exception error) {
                android.util.Log.w(SmbHost.TAG, "a request of //" + host.host + "/" + share + " (" + path + ") failed, attempt " + attempt + ": " + error);
                host.drop();
                if (attempt >= 1) {
                    throw DriveRefusal.unreached("the share //" + host.host + "/" + share + " stopped answering: " + error.getClass().getSimpleName() + (error.getMessage() == null ? "" : ": " + error.getMessage()));
                }
            }
        }
    }

    // --------------------------------------------------------------------------------- reading

    @Override
    public Item stat(String rel) throws DriveRefusal {
        final String path = norm(rel);
        final String full = full(path);
        return ask(path, (disk) -> {
            try {
                FileAllInformation info = disk.getFileInformation(full);
                return new Item(nameOf(path), info.getStandardInformation().isDirectory(), info.getStandardInformation().getEndOfFile(), info.getBasicInformation().getLastWriteTime().toEpochMillis());
            } catch (SMBApiException error) {
                if (isMissing(error)) return null;
                throw error;
            }
        });
    }

    @Override
    public List<Item> list(String rel, boolean isHiddenShown) throws DriveRefusal {
        final String path = norm(rel);
        final String full = full(path);
        return ask(path, (disk) -> {
            List<Item> result = new ArrayList<>();
            for (FileIdBothDirectoryInformation one : disk.list(full)) {
                String name = one.getFileName();
                if (name.equals(".") || name.equals("..")) continue;
                if (!isHiddenShown && isHidden(name)) continue;
                boolean isDir = (one.getFileAttributes() & FileAttributes.FILE_ATTRIBUTE_DIRECTORY.getValue()) != 0;
                result.add(new Item(name, isDir, one.getEndOfFile(), one.getLastWriteTime().toEpochMillis()));
            }
            return result;
        });
    }

    // a file of the share, opened: read at any place, written at any place
    class Open implements Reader, Writer {
        final File file;

        Open(File file) {
            this.file = file;
        }

        @Override
        public int read(byte[] buffer, long offset, int length) throws Exception {
            return file.read(buffer, offset, 0, length);
        }

        @Override
        public void write(byte[] buffer, long offset, int count) throws Exception {
            int written = 0;
            while (written < count) written += (int) file.write(buffer, offset + written, written, count - written);
        }

        @Override
        public void renameTo(String rel, boolean isReplaced) throws Exception {
            file.rename(full(rel), isReplaced);
        }

        @Override
        public void timeSet(long mtimeMs) {
            if (mtimeMs <= 0) return;
            try {
                // the times left as they are but when it was changed; 0 as attributes: left as they are
                file.setFileInformation(new FileBasicInformation(FileBasicInformation.DONT_SET, FileBasicInformation.DONT_SET, FileTime.ofEpochMillis(mtimeMs), FileBasicInformation.DONT_SET, 0));
            } catch (Exception ignored) { }
        }

        @Override
        public void close() {
            try { file.close(); } catch (Exception ignored) { }
        }
    }

    // a file opened to be read: whoever asked closes it
    @Override
    public Open openRead(String rel) throws DriveRefusal {
        final String path = norm(rel);
        final String full = full(path);
        return new Open(ask(path, (disk) -> disk.openFile(full, EnumSet.of(AccessMask.GENERIC_READ), null, SMB2ShareAccess.ALL, SMB2CreateDisposition.FILE_OPEN, null)));
    }

    // a file opened to be written whole (made, or emptied)
    @Override
    public Open openWrite(String rel, boolean isNewOnly) throws DriveRefusal {
        final String path = norm(rel);
        final String full = full(path);
        return new Open(ask(path, (disk) -> disk.openFile(full, EnumSet.of(AccessMask.GENERIC_READ, AccessMask.GENERIC_WRITE, AccessMask.DELETE), EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL), SMB2ShareAccess.ALL,
            isNewOnly ? SMB2CreateDisposition.FILE_CREATE : SMB2CreateDisposition.FILE_OVERWRITE_IF, null)));
    }

    // -------------------------------------------------------------------------------- changing

    @Override
    public void mkdirs(String rel) throws DriveRefusal {
        List<String> list = partList(rel);
        StringBuilder path = new StringBuilder();
        for (String part : list) {
            if (path.length() > 0) path.append('/');
            path.append(part);
            final String here = path.toString();
            final String full = full(here);
            ask(here, (disk) -> {
                if (!disk.folderExists(full)) {
                    if (disk.fileExists(full)) throw DriveRefusal.exists(here);
                    disk.mkdir(full);
                }
                return null;
            });
        }
    }

    @Override
    public void move(String relOld, String relNew, boolean isReplaced) throws DriveRefusal {
        final String pathOld = norm(relOld);
        final String pathNew = norm(relNew);
        final String fullOld = full(pathOld);
        final String fullNew = full(pathNew);
        boolean isCase = !pathOld.equals(pathNew) && pathOld.equalsIgnoreCase(pathNew);
        if (!isCase && !isReplaced && stat(pathNew) != null) throw DriveRefusal.exists(pathNew);
        ask(pathOld, (disk) -> {
            try (DiskEntry entry = disk.open(fullOld, EnumSet.of(AccessMask.DELETE, AccessMask.FILE_READ_ATTRIBUTES), null, SMB2ShareAccess.ALL, SMB2CreateDisposition.FILE_OPEN, null)) {
                entry.rename(fullNew, isReplaced);
            }
            return null;
        });
    }

    // moved to a path of another drive of the same share
    @Override
    public void moveTo(String relOld, Drive to, String relNew) throws DriveRefusal {
        if (!isSameVolume(to)) throw DriveRefusal.bad("a thing is moved by a rename inside one share alone");
        final String pathOld = norm(relOld);
        final String fullOld = full(pathOld);
        final String fullNew = ((SmbDrive) to).full(relNew);
        ask(pathOld, (disk) -> {
            try (DiskEntry entry = disk.open(fullOld, EnumSet.of(AccessMask.DELETE, AccessMask.FILE_READ_ATTRIBUTES), null, SMB2ShareAccess.ALL, SMB2CreateDisposition.FILE_OPEN, null)) {
                entry.rename(fullNew, false);
            }
            return null;
        });
    }

    @Override
    public void removeFile(String rel) throws DriveRefusal {
        final String path = norm(rel);
        final String full = full(path);
        ask(path, (disk) -> { disk.rm(full); return null; });
    }

    @Override
    public void removeFolderEmpty(String rel) throws DriveRefusal {
        final String path = norm(rel);
        final String full = full(path);
        ask(path, (disk) -> { disk.rmdir(full, false); return null; });
    }
}
