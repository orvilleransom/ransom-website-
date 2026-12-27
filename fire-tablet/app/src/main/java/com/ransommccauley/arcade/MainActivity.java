package com.ransommccauley.arcade;

import android.app.Activity;
import android.os.Bundle;
import android.net.Uri;
import android.webkit.*;
import android.view.View;
import android.graphics.Color;
import java.io.ByteArrayInputStream;
import java.io.IOException;

public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";
    private WebView web;
    private boolean internal(Uri u) {
        return "https".equals(u.getScheme()) && HOST.equals(u.getHost())
            && u.getPort() == -1 && u.getUserInfo() == null;
    }
    private boolean page(Uri u) {
        return internal(u) && "/index.html".equals(u.getPath()) && u.getQuery() == null;
    }
    private WebResourceResponse blocked() {
        return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",
            java.util.Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(12,12,15));
        setContentView(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        web.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest request){ request.deny(); }
        });
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request){
                return !page(request.getUrl());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url){
                return !page(Uri.parse(url));
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request){
                Uri u = request.getUrl();
                if (!internal(u) || !"GET".equals(request.getMethod())) return blocked();
                String path = u.getPath();
                if(path==null || !path.matches("/(index\\.html|rm_logo\\.png|three/[a-zA-Z0-9._-]+\\.js)")) return blocked();
                String mime=path.endsWith(".html")?"text/html":path.endsWith(".png")?"image/png":"text/javascript";
                try {
                    return new WebResourceResponse(mime,mime.equals("image/png")?null:"UTF-8",
                        getAssets().open(path.substring(1)));
                } catch(IOException e){return blocked();}
            }
        });
        web.loadUrl(HOME+"#home");
    }
    @Override public void onBackPressed(){
        String current = web.getUrl();
        if(current != null && !current.endsWith("#home")) {
            web.evaluateJavascript("location.hash='#home'",null);
        } else super.onBackPressed();
    }
    @Override protected void onPause(){ web.onPause(); super.onPause(); }
    @Override protected void onResume(){ super.onResume(); if(web!=null)web.onResume(); }
    @Override protected void onDestroy(){ if(web!=null){web.destroy(); web=null;} super.onDestroy(); }
}
