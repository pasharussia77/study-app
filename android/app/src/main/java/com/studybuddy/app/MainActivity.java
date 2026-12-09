package com.studybuddy.app;

import android.Manifest;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewAssetLoader;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

public class MainActivity extends Activity {
    static final String LIVE = "https://pasharussia77.github.io/study-app/";
    static final String LIVE_HOST = "pasharussia77.github.io";
    static final String ASSET_HOST = "appassets.androidplatform.net";
    static final String SNAPSHOT = "https://" + ASSET_HOST + "/assets/www/index.html";
    static final int REQ_MIC = 1, REQ_FILE = 2;

    /* Saves any <a download> click (blob or normal link) into the phone's Downloads folder. */
    static final String BRIDGE_JS =
        "(function(){if(window.__mshDl)return;window.__mshDl=true;" +
        "document.addEventListener('click',function(e){" +
        "var a=e.target&&e.target.closest?e.target.closest('a[download]'):null;" +
        "if(!a||!window.StudyBuddyApp||!a.href)return;" +
        "e.preventDefault();e.stopPropagation();" +
        "var name=a.getAttribute('download')||'download';" +
        "fetch(a.href).then(function(r){return r.blob();}).then(function(b){" +
        "var fr=new FileReader();fr.onloadend=function(){var s=fr.result;" +
        "window.StudyBuddyApp.saveFile(name,b.type||'application/octet-stream',s.substring(s.indexOf(',')+1));};" +
        "fr.readAsDataURL(b);});" +
        "},true);})();";

    WebView web;
    WebViewAssetLoader loader;
    boolean onFallback = false;
    PermissionRequest pendingPerm;
    ValueCallback<Uri[]> chooserCb;
    Uri camUri;
    String lastPick = "none yet";

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        loader = new WebViewAssetLoader.Builder()
                .setDomain(ASSET_HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        web = new WebView(this);
        web.setBackgroundColor(0xFFF3EFFF);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " StudyBuddyApp/1");
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        web.addJavascriptInterface(new Bridge(), "StudyBuddyApp");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return loader.shouldInterceptRequest(r.getUrl());
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String h = r.getUrl().getHost();
                if (LIVE_HOST.equals(h) || ASSET_HOST.equals(h)) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception ignored) {}
                return true;
            }
            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame() && !onFallback && r.getUrl().toString().startsWith(LIVE)) {
                    onFallback = true;           /* live site unreachable and nothing saved: open the bundled copy */
                    v.loadUrl(SNAPSHOT);
                }
            }
            @Override
            public void onPageFinished(WebView v, String url) {
                if (url == null) return;
                if (url.startsWith(LIVE)) onFallback = false;
                if (url.startsWith(LIVE) || url.startsWith("https://" + ASSET_HOST)) v.evaluateJavascript(BRIDGE_JS, null);
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest req) {
                runOnUiThread(() -> {
                    String o = req.getOrigin().getHost();
                    boolean mine = LIVE_HOST.equals(o) || ASSET_HOST.equals(o);
                    boolean audio = false;
                    for (String r : req.getResources()) if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) audio = true;
                    if (!mine || !audio) { req.deny(); return; }
                    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        req.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                    } else {
                        pendingPerm = req;
                        requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
                    }
                });
            }
            @Override
            public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (chooserCb != null) chooserCb.onReceiveValue(null);
                chooserCb = cb;
                camUri = null;
                try {
                    if (p.isCaptureEnabled()) {
                        // "Take photo": open the camera app directly, saving into Pictures/StudyBuddy
                        ContentValues cv = new ContentValues();
                        cv.put(MediaStore.Images.Media.DISPLAY_NAME, "StudyBuddy_" + System.currentTimeMillis() + ".jpg");
                        cv.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                        cv.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/StudyBuddy");
                        camUri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                        Intent ci = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                        ci.putExtra(MediaStore.EXTRA_OUTPUT, camUri);
                        ci.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivityForResult(ci, REQ_FILE);
                    } else {
                        startActivityForResult(p.createIntent(), REQ_FILE);
                    }
                }
                catch (Exception e) {
                    if (camUri != null) { try { getContentResolver().delete(camUri, null, null); } catch (Exception x) { } camUri = null; }
                    chooserCb = null; return false;
                }
                return true;
            }
        });

        if (b != null) web.restoreState(b); else web.loadUrl(LIVE);
        hideBars();
    }

    void hideBars() {
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        c.hide(WindowInsetsCompat.Type.systemBars());
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideBars();
    }

    boolean online() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        Network n = cm.getActiveNetwork();
        NetworkCapabilities c = n == null ? null : cm.getNetworkCapabilities(n);
        return c != null && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        if (onFallback && online()) { onFallback = false; web.loadUrl(LIVE); }   /* back online: go to the live app */
    }

    @Override
    protected void onPause() { web.onPause(); super.onPause(); }

    @Override
    protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req != REQ_FILE) { super.onActivityResult(req, res, data); return; }
        ValueCallback<Uri[]> cb = chooserCb;
        chooserCb = null;
        if (cb == null) { lastPick = "result " + res + " but no waiting callback"; camUri = null; return; }
        Uri[] out = null;
        try {
            if (camUri != null) {
                if (res == Activity.RESULT_OK) out = new Uri[]{camUri};
                else { try { getContentResolver().delete(camUri, null, null); } catch (Exception x) { } }
                lastPick = "camera result " + res + " -> " + (out == null ? 0 : 1);
            } else if (res == Activity.RESULT_OK && data != null) {
                android.content.ClipData cd = data.getClipData();
                if (cd != null && cd.getItemCount() > 0) {
                    out = new Uri[cd.getItemCount()];
                    for (int i = 0; i < out.length; i++) out[i] = cd.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    out = new Uri[]{data.getData()};
                }
                lastPick = "picker result " + res + " -> " + (out == null ? 0 : out.length) + (out != null && out.length > 0 ? " first " + out[0] : "");
            } else {
                lastPick = "picker result " + res + (data == null ? " no data" : " with data, not OK");
            }
        } catch (Exception e) {
            out = null;
            lastPick = "picker error " + e;
        }
        camUri = null;
        final Uri[] src = out;
        if (src == null || src.length == 0) { cb.onReceiveValue(src); return; }
        // Copy each picked file into the app's own storage now, while this app still has permission to read it.
        new Thread(() -> {
            Uri[] done = new Uri[src.length];
            String note;
            try {
                File dir = new File(getCacheDir(), "picks");
                dir.mkdirs();
                File[] old = dir.listFiles();
                if (old != null) for (File o : old) o.delete();
                for (int i = 0; i < src.length; i++) {
                    String ext = "bin";
                    String mt = getContentResolver().getType(src[i]);
                    if (mt != null) { String e = MimeTypeMap.getSingleton().getExtensionFromMimeType(mt); if (e != null) ext = e; }
                    File f = new File(dir, "pick_" + System.currentTimeMillis() + "_" + i + "." + ext);
                    try (InputStream in = getContentResolver().openInputStream(src[i]); OutputStream o = new FileOutputStream(f)) {
                        byte[] buf = new byte[65536]; int n;
                        while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
                    }
                    done[i] = Uri.fromFile(f);
                }
                note = " | copied " + src.length + " into app storage";
            } catch (Exception e) {
                done = src;
                note = " | copy failed " + e;
            }
            final Uri[] result = done;
            lastPick += note;
            runOnUiThread(() -> cb.onReceiveValue(result));
        }).start();
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] results) {
        super.onRequestPermissionsResult(req, perms, results);
        if (req == REQ_MIC && pendingPerm != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED)
                pendingPerm.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            else pendingPerm.deny();
            pendingPerm = null;
        }
    }

    class Bridge {
        @JavascriptInterface
        public String info() {
            String build = "?";
            try { build = String.valueOf(getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode()); } catch (Exception e) { }
            return "APK build " + build + " | last file pick: " + lastPick;
        }
        @JavascriptInterface
        public void shareText(String title, String text) {
            runOnUiThread(() -> {
                try {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("text/plain");
                    send.putExtra(Intent.EXTRA_SUBJECT, title);
                    send.putExtra(Intent.EXTRA_TEXT, text);
                    startActivity(Intent.createChooser(send, title));
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Could not open the share menu", Toast.LENGTH_LONG).show();
                }
            });
        }
        @JavascriptInterface
        public void saveFile(String name, String mime, String b64) {
            new Thread(() -> {
                try {
                    byte[] data = Base64.decode(b64, Base64.DEFAULT);
                    String safe = name.replaceAll("[\\\\/:*?\"<>|]", "_");
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                    v.put(MediaStore.Downloads.MIME_TYPE, mime);
                    v.put(MediaStore.Downloads.IS_PENDING, 1);
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                    try (OutputStream o = getContentResolver().openOutputStream(uri)) { o.write(data); }
                    v.clear();
                    v.put(MediaStore.Downloads.IS_PENDING, 0);
                    getContentResolver().update(uri, v, null, null);
                } catch (Exception e) {
                    runOnUiThread(() -> Toast.makeText(MainActivity.this, "Could not save the file", Toast.LENGTH_LONG).show());
                }
            }).start();
        }
    }
}
