package io.github.wwf971.fileremote.smb;

import android.Manifest;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.HashMap;
import java.util.Map;

import io.github.wwf971.capacitorcommon.drive.Drive;
import io.github.wwf971.capacitorcommon.drive.DriveEnginePlugin;
import io.github.wwf971.capacitorcommon.drive.DriveRefusal;

// The plugin SmbDirect: what the page of the app asks the phone itself, so that a drive is asked
// directly on the network of its disk (@file-access-smb/doc/file-remote-direct.md), and the storage of
// the phone is a drive of its own (the drive "device"). Every method answers { code, message, data } as
// an api of file-remote does, so the store of the page treats the cloud source and this one alike
// (@file-access-smb/mobile-capacitor/src/direct/direct-host.js is the other side).
//
// The ENGINE is capacitor-common's (@capacitor-common/android: DriveEnginePlugin over DriveCore): the
// lists, the texts, the small pictures, the jobs, the address the bytes are read at, the storage of the
// phone, a file saved into Downloads. Here is only what is file-remote's own: a share of a network disk
// as a kind of drive of that engine (SmbDrive in the session of its SmbHost), opened and closed, and
// whether a host answers on its smb port.
@CapacitorPlugin(name = "SmbDirect", permissions = {
    @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE })
})
public class SmbDirectPlugin extends DriveEnginePlugin {
    // the sessions of the disks the drives lie on: one a host and an account, shared by its drives
    private final Map<String, SmbHost> hostByKey = new HashMap<>();

    @Override
    public void load() {
        // the temporary name of a file being written is the one the agent at home gives such files
        Drive.tempTagSet("file-remote");
        super.load();
    }

    // whether a host answers on its smb port from where the phone is now
    @PluginMethod
    public void probe(final PluginCall call) {
        final String host = text(call, "host");
        final int port = call.getInt("port", 445);
        final int timeoutMs = call.getInt("timeoutMs", 1500);
        new Thread(() -> {
            boolean isReached = false;
            if (!host.isEmpty()) {
                try (Socket socket = new Socket()) {
                    socket.connect(new InetSocketAddress(host, port <= 0 ? 445 : port), timeoutMs);
                    isReached = true;
                } catch (Throwable ignored) { }
            }
            JSObject data = new JSObject();
            data.put("isReached", isReached);
            call.resolve(DriveRefusal.ok(data));
        }).start();
    }

    // a folder of a share taken into the engine as a drive: from then on every function answers for it
    @PluginMethod
    public void open(final PluginCall call) {
        run(call, () -> {
            String driveId = text(call, "driveId");
            String host = text(call, "host");
            int port = call.getInt("port", 445);
            String share = text(call, "share");
            String user = text(call, "user");
            String password = text(call, "password");
            String domain = text(call, "domain");
            if (driveId.isEmpty() || host.isEmpty() || share.isEmpty()) throw DriveRefusal.bad("a drive asked directly names its id, its host and its share");
            String shareName = share.replace("\\", "").replace("/", "");
            SmbHost found;
            synchronized (hostByKey) {
                String key = SmbHost.keyOf(host, port, user, domain);
                found = hostByKey.get(key);
                if (found == null || !found.isSameAccount(password)) {
                    if (found != null) found.drop();
                    found = new SmbHost(host, port, user, password, domain);
                    hostByKey.put(key, found);
                }
            }
            SmbDrive drive = new SmbDrive(driveId, found, shareName, text(call, "path"));
            Drive.Item root = drive.stat("");
            if (root == null || !root.isDir) throw DriveRefusal.unreached("the folder of the drive is not there on //" + host + "/" + shareName);
            core.driveAdd(driveId, drive);
            return new JSObject();
        });
    }

    // a drive let go; the session of its disk too, once no drive of the engine lies on it
    @PluginMethod
    public void close(final PluginCall call) {
        run(call, () -> {
            Drive closed = core.driveRemove(text(call, "driveId"));
            if (closed instanceof SmbDrive) {
                SmbDrive drive = (SmbDrive) closed;
                boolean isUsed = false;
                for (Drive other : core.driveList()) if (other instanceof SmbDrive && ((SmbDrive) other).host == drive.host) isUsed = true;
                if (!isUsed) {
                    synchronized (hostByKey) {
                        drive.host.drop();
                        hostByKey.remove(drive.host.key());
                    }
                }
            }
            return new JSObject();
        });
    }
}
