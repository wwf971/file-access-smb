package io.github.wwf971.fileremote;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

import io.github.wwf971.capacitorcommon.edit.MediaEditPlugin;
import io.github.wwf971.capacitorcommon.serve.LocalServePlugin;
import io.github.wwf971.fileremote.smb.SmbDirectPlugin;

// The one activity of the app: Capacitor's, with the plugins it uses registered before the page loads.
//   SmbDirect   the app's own (smb/SmbDirectPlugin.java): the engine of drives of capacitor-common with a
//               share of a network disk as a kind of drive (direct mode), the storage of the phone as a
//               drive, a file saved to the phone
//   MediaEdit   capacitor-common's: a picture cut in space, a film cut in time, of a file that lies on the phone
//   LocalServe  capacitor-common's: the file server of the phone (FTP on the local network), its config and when it runs
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SmbDirectPlugin.class);
        registerPlugin(MediaEditPlugin.class);
        registerPlugin(LocalServePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
