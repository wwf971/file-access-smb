package io.github.wwf971.fileremote.smb;

import io.github.wwf971.capacitorcommon.drive.DriveRefusal;
import com.hierynomus.mssmb2.SMBApiException;
import com.hierynomus.smbj.SMBClient;
import com.hierynomus.smbj.SmbConfig;
import com.hierynomus.smbj.auth.AuthenticationContext;
import com.hierynomus.smbj.connection.Connection;
import com.hierynomus.smbj.session.Session;
import com.hierynomus.smbj.share.DiskShare;
import com.hierynomus.smbj.share.Share;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

// One session of one account at one host (the library smbj), and the shares opened in it. The drives
// of one network disk share it (SmbDrive): one connection carries them all, and a copy between two of
// its shares is done by the disk itself. A session that was lost is made again by whoever asks next.
public class SmbHost {
    static final int TIMEOUT_SEC = 12;
    static final String TAG = "FileRemoteSmb";

    final String host;
    final int port;
    final String user;
    final String domain;
    private final char[] password;

    private SMBClient client;
    private Connection connection;
    private Session session;
    private final Map<String, DiskShare> diskByShare = new HashMap<>();

    SmbHost(String host, int port, String user, String password, String domain) {
        this.host = host;
        this.port = port <= 0 ? 445 : port;
        this.user = user == null ? "" : user;
        this.domain = domain == null ? "" : domain;
        this.password = (password == null ? "" : password).toCharArray();
    }

    static String keyOf(String host, int port, String user, String domain) {
        return host + ":" + (port <= 0 ? 445 : port) + ":" + (domain == null ? "" : domain) + "\\" + (user == null ? "" : user);
    }

    String key() {
        return keyOf(host, port, user, domain);
    }

    boolean isSameAccount(String passwordGiven) {
        return new String(password).equals(passwordGiven == null ? "" : passwordGiven);
    }

    // the share of a name, opened in the session of the host (both made when absent)
    synchronized DiskShare disk(String shareName) throws DriveRefusal {
        DiskShare found = diskByShare.get(shareName);
        if (found != null && found.isConnected() && connection != null && connection.isConnected()) return found;
        try {
            if (connection == null || !connection.isConnected() || session == null) {
                drop();
                SmbConfig config = SmbConfig.builder()
                    .withTimeout(TIMEOUT_SEC, TimeUnit.SECONDS)
                    .withSoTimeout(TIMEOUT_SEC * 3, TimeUnit.SECONDS)
                    .withMultiProtocolNegotiate(true)
                    .withDfsEnabled(false)
                    // a folder is listed from the disk every time: under a lease of a folder the library
                    // answers a list from its own memory until the disk says the folder changed, and a
                    // disk says nothing of what changed it by another way than smb (its own programs)
                    .withDirectoryLeasingEnabled(false)
                    .build();
                android.util.Log.i(TAG, "connecting to " + host + ":" + port + " as " + (user.isEmpty() ? "(a guest)" : user));
                client = new SMBClient(config);
                connection = client.connect(host, port);
                AuthenticationContext account = user.isEmpty()
                    ? AuthenticationContext.guest()
                    : new AuthenticationContext(user, password, domain.isEmpty() ? null : domain);
                session = connection.authenticate(account);
            }
            Share share = session.connectShare(shareName);
            if (!(share instanceof DiskShare)) {
                share.close();
                throw DriveRefusal.unreached("//" + host + "/" + shareName + " is no share of files");
            }
            diskByShare.put(shareName, (DiskShare) share);
            return (DiskShare) share;
        } catch (DriveRefusal refusal) {
            throw refusal;
        } catch (SMBApiException error) {
            long status = error.getStatusCode();
            drop();
            if (status == 0xC000006DL || status == 0xC000006AL || status == 0xC0000064L || status == 0xC0000072L || status == 0xC000015BL || status == 0xC0000022L) {
                throw new DriveRefusal(DriveRefusal.CODE_NOT_READY, "the account " + (user.isEmpty() ? "(a guest)" : user) + " was refused by " + host + " (" + error.getStatus() + ")", "driveUnreached", moreOf("accountRefused"));
            }
            if (status == 0xC00000CCL) {
                throw new DriveRefusal(DriveRefusal.CODE_NOT_READY, host + " has no share named " + shareName, "driveUnreached", moreOf("shareMissing"));
            }
            throw DriveRefusal.unreached("the share //" + host + "/" + shareName + " was not opened: " + error.getStatus());
        } catch (Exception error) {
            drop();
            throw DriveRefusal.unreached("the share //" + host + "/" + shareName + " was not reached: " + error.getClass().getSimpleName() + (error.getMessage() == null ? "" : ": " + error.getMessage()));
        }
    }

    private static com.getcapacitor.JSObject moreOf(String detail) {
        com.getcapacitor.JSObject more = new com.getcapacitor.JSObject();
        more.put("detail", detail);
        return more;
    }

    // everything of the session let go: whoever asks next makes it again
    synchronized void drop() {
        if (connection != null) android.util.Log.i(TAG, "the session of " + host + ":" + port + " is let go");
        // the connection is closed at once, without saying goodbye: a goodbye to a disk that no longer
        // answers is waited for as long as any request (and whoever asked waits with it)
        diskByShare.clear();
        try { if (connection != null) connection.close(true); } catch (Exception ignored) { }
        try { if (client != null) client.close(); } catch (Exception ignored) { }
        session = null;
        connection = null;
        client = null;
    }
}
