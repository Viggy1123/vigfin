package com.vigfin.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;

/**
 * Full-screen window onto the server's TV page. Everything you see comes from the server, so updating the
 * server updates this app too. This class only handles the server address, remote keys and the screen.
 */
public class MainActivity extends Activity {
  private static final String DEFAULT_SERVER = "http://192.168.86.27:8097";

  private WebView web;
  private FrameLayout root;
  private AlertDialog dialog;
  private volatile String server;

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    server = prefs().getString("server", DEFAULT_SERVER);
    root = new FrameLayout(this);
    root.setBackgroundColor(Color.BLACK);
    setContentView(root);
    openPage();
  }

  private SharedPreferences prefs() {
    return getSharedPreferences("vigfin", MODE_PRIVATE);
  }

  @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
  private void openPage() {
    if (web != null) {
      root.removeView(web);
      web.destroy();
    }
    web = new WebView(this);
    web.setBackgroundColor(Color.BLACK);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setUseWideViewPort(true); // the page is laid out 1920 wide on every TV
    s.setLoadWithOverviewMode(true);
    s.setAllowFileAccess(false);
    web.setWebChromeClient(new WebChromeClient());
    web.setWebViewClient(new WebViewClient() {
      @Override
      public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        // never leave the server: the page has a bridge into this app
        return !isServer(r.getUrl());
      }

      @Override
      public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
        if (r.isForMainFrame()) askServer("Can't reach " + server);
      }

      @Override
      public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) {
        openPage(); // the system reclaimed the page's memory: start over instead of crashing
        return true;
      }
    });
    web.addJavascriptInterface(new Bridge(), "VigfinAndroid");
    root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    web.requestFocus(View.FOCUS_DOWN);
    web.loadUrl(server + "/tv/");
  }

  /** Same host, so an http to https redirect on the server still works. */
  private boolean isServer(Uri url) {
    String host = Uri.parse(server).getHost();
    return host != null && host.equalsIgnoreCase(url.getHost());
  }

  static String clean(String in) {
    String t = in.trim().replaceAll("/+$", "").replaceAll("/tv$", "");
    if (t.isEmpty()) return "";
    return t.matches("(?i)^https?://.*") ? t : "http://" + t;
  }

  private void askServer(String title) {
    if (isFinishing() || (dialog != null && dialog.isShowing())) return;
    final EditText box = new EditText(this);
    box.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
    box.setSingleLine(true);
    box.setText(server);
    dialog = new AlertDialog.Builder(this)
        .setTitle(title)
        .setMessage("Address of your Vigfin server:")
        .setView(box)
        .setPositiveButton("Connect", (d, w) -> {
          String s = clean(box.getText().toString());
          if (!s.isEmpty()) {
            server = s;
            prefs().edit().putString("server", s).apply();
          }
          openPage();
        })
        .setNegativeButton("Exit", (d, w) -> finish())
        .setCancelable(false)
        .create();
    dialog.show();
    dialog.getButton(AlertDialog.BUTTON_POSITIVE).requestFocus();
  }

  /** Called by the TV page (see src/tv/platform.ts). */
  private class Bridge {
    @JavascriptInterface
    public void exit() {
      runOnUiThread(MainActivity.this::finish);
    }

    @JavascriptInterface
    public void keepScreenOn(boolean on) {
      runOnUiThread(() -> {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
      });
    }

    @JavascriptInterface
    public void changeServer() {
      runOnUiThread(() -> askServer("Change server"));
    }
  }

  /** Keys Android keeps for itself or that web pages never see, passed on by name. */
  private static String pageKey(int code) {
    switch (code) {
      case KeyEvent.KEYCODE_BACK: return "GoBack";
      case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: return "MediaPlayPause";
      case KeyEvent.KEYCODE_MEDIA_PLAY: return "MediaPlay";
      case KeyEvent.KEYCODE_MEDIA_PAUSE: return "MediaPause";
      case KeyEvent.KEYCODE_MEDIA_STOP: return "MediaStop";
      case KeyEvent.KEYCODE_MEDIA_REWIND: return "MediaRewind";
      case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: return "MediaFastForward";
      case KeyEvent.KEYCODE_CHANNEL_UP: return "ChannelUp";
      case KeyEvent.KEYCODE_CHANNEL_DOWN: return "ChannelDown";
      default: return null;
    }
  }

  @Override
  public boolean dispatchKeyEvent(KeyEvent e) {
    String name = pageKey(e.getKeyCode());
    if (name == null || web == null) return super.dispatchKeyEvent(e);
    if (e.getAction() == KeyEvent.ACTION_DOWN && (e.getRepeatCount() == 0 || name.equals("MediaRewind") || name.equals("MediaFastForward"))) {
      // if the page is not running yet, Back still has to work
      web.evaluateJavascript(
          "(function(){if(!document.querySelector('#root *'))return 0;document.dispatchEvent(new KeyboardEvent('keydown',{key:'" + name + "',repeat:" + (e.getRepeatCount() > 0)
              + ",bubbles:true,cancelable:true}));return 1})()",
          r -> {
            if ("GoBack".equals(name) && !"1".equals(r)) finish();
          });
    }
    return true;
  }

  @Override
  protected void onStop() {
    super.onStop();
    if (web != null) web.onPause(); // also tells the page it is hidden, which pauses the video
  }

  @Override
  protected void onStart() {
    super.onStart();
    if (web != null) web.onResume();
  }

  @Override
  protected void onDestroy() {
    if (dialog != null) dialog.dismiss();
    if (web != null) {
      root.removeView(web);
      web.destroy();
    }
    super.onDestroy();
  }
}
