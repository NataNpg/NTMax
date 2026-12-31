package br.com.comboflix.tv;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.webkit.ConsoleMessage;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.util.Log;
import java.util.ArrayList;

public class NtChrome extends WebChromeClient {
    @Override
    public boolean onConsoleMessage(ConsoleMessage msg) {
        if (msg != null && msg.message() != null) {
            String m = msg.message();
            if (m.startsWith("[NTMax]")) {
                Log.i("NTMax", m + " (" + msg.sourceId() + ":" + msg.lineNumber() + ")");
            } else if (msg.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                Log.w("NTMaxWeb", m + " (" + msg.sourceId() + ":" + msg.lineNumber() + ")");
            }
        }
        return super.onConsoleMessage(msg);
    }

    @Override
    public void onPermissionRequest(PermissionRequest request) {
        if (request == null) return;
        ArrayList<String> ok = new ArrayList<String>();
        for (String r : request.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) ok.add(r);
        }
        if (ok.isEmpty()) {
            request.deny();
        } else {
            request.grant(ok.toArray(new String[0]));
        }
    }

    public static void ensureCamera(Activity a) {
        try {
            if (a.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                a.requestPermissions(new String[]{Manifest.permission.CAMERA}, 77);
            }
        } catch (Throwable t) {
        }
    }
}
