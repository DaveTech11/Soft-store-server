package com.softstore.app;

import android.app.DownloadManager;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Downloads an APK into the public Downloads folder via Android's
// DownloadManager, so tapping Install inside the WebView does NOT navigate
// away to the browser. JS polls status() for progress.
@CapacitorPlugin(name = "ApkDownloader")
public class ApkDownloaderPlugin extends Plugin {

    private DownloadManager manager() {
        return (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
    }

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        String filename = call.getString("filename", "app.apk");
        if (url == null || url.isEmpty()) {
            call.reject("url is required");
            return;
        }
        String safe = filename.replaceAll("[/\\\\:*?\"<>|\\r\\n]", "_").trim();
        if (safe.isEmpty()) safe = "app.apk";

        DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
        req.setTitle(safe);
        req.setDescription("Downloading via Soft Store");
        req.setMimeType("application/vnd.android.package-archive");
        req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safe);
        req.allowScanningByMediaScanner();

        long id = manager().enqueue(req);
        JSObject ret = new JSObject();
        ret.put("id", id);
        call.resolve(ret);
    }

    @PluginMethod
    public void status(PluginCall call) {
        Long id = call.getLong("id");
        if (id == null) {
            call.reject("id is required");
            return;
        }
        DownloadManager.Query q = new DownloadManager.Query();
        q.setFilterById(id);
        JSObject ret = new JSObject();
        ret.put("id", id);
        try (Cursor c = manager().query(q)) {
            if (c != null && c.moveToFirst()) {
                int status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                long downloaded = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                long total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                int progress = 0;
                if (status == DownloadManager.STATUS_SUCCESSFUL) {
                    progress = 100;
                } else if (total > 0) {
                    progress = (int) (downloaded * 100 / total);
                }
                ret.put("status", status);
                ret.put("progress", progress);
                ret.put("downloaded", downloaded);
                ret.put("total", total);
            } else {
                ret.put("status", -1);
                ret.put("progress", 0);
            }
        }
        call.resolve(ret);
    }
}
