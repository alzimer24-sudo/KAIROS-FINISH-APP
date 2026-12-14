package it.kairos.start;

import android.app.Activity;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.media.AudioTrack;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.JavascriptInterface;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.LinkProperties;
import android.net.LinkAddress;
import android.os.SystemClock;
import java.net.InetAddress;
import java.net.Proxy;
import org.json.JSONObject;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
 private WebView web;
 private final Handler audioHandler = new Handler(Looper.getMainLooper());
 private AudioTrack activeTone;
 private volatile boolean audioForeground = false;
 private volatile int lifecycleGeneration = 0;
 private final ExecutorService io = Executors.newSingleThreadExecutor();
 private volatile boolean statusPending = false;

 @Override public void onCreate(Bundle state) {
  super.onCreate(state);
  setVolumeControlStream(AudioManager.STREAM_MUSIC);
  getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
  web = new WebView(this);
  web.getSettings().setJavaScriptEnabled(true);
  web.getSettings().setDomStorageEnabled(true);
  web.getSettings().setAllowFileAccessFromFileURLs(false);
  web.getSettings().setAllowUniversalAccessFromFileURLs(false);
  web.addJavascriptInterface(new StartBridge(), "KairosStart");
  web.setWebViewClient(new WebViewClient() {
   @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
    return !url.startsWith("file:///android_asset/");
   }
   @Override public boolean shouldOverrideUrlLoading(WebView view, android.webkit.WebResourceRequest request) {
    return !request.getUrl().toString().startsWith("file:///android_asset/");
   }
  });
  setContentView(web);
  web.loadUrl("file:///android_asset/index.html");
 }

 private void js(String fn, String value) {
  runOnUiThread(() -> {
   if(web != null) web.evaluateJavascript("window." + fn + "(" + JSONObject.quote(value) + ")", null);
  });
 }

 private void jsNetwork(String fn,String value,int generation) {
  runOnUiThread(() -> {
   if(web != null && audioForeground && generation==lifecycleGeneration)
    web.evaluateJavascript("window." + fn + "(" + JSONObject.quote(value) + ")", null);
  });
 }
 private void releaseTone() {
  AudioTrack tone = activeTone;
  activeTone = null;
  if(tone != null) {
   try { tone.stop(); } catch(Exception ignored) {}
   try { tone.release(); } catch(Exception ignored) {}
  }
 }
 private void playTone(int hz, int ms) {
  if(!audioForeground || hz < 300 || hz > 3000 || ms < 50 || ms > 950) {js("KAIROS_AUDIO_ERROR","Audio non disponibile in questo stato");return;}
  releaseTone();
  final int rate = 44100;
  int count = rate * ms / 1000;
  short[] samples = new short[count];
  int ramp = rate / 200;
  for(int i=0;i<count;i++) {
   double fade = Math.min(1.0, Math.min(i, count-1-i)/(double)ramp);
   samples[i] = (short)(24500 * fade * Math.sin(2.0*Math.PI*hz*i/rate));
  }
  try {
   activeTone = new AudioTrack.Builder()
     .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
     .setAudioFormat(new AudioFormat.Builder().setSampleRate(rate).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
     .setBufferSizeInBytes(count*2).setTransferMode(AudioTrack.MODE_STATIC).build();
   final AudioTrack tone = activeTone;
   if(tone.write(samples,0,count)!=count || tone.getState()!=AudioTrack.STATE_INITIALIZED) throw new IllegalStateException("Caricamento audio non riuscito");
   tone.setVolume(1.0f);
   tone.play();
   js("KAIROS_AUDIO_STATUS","Riproduzione avviata · verifica volume multimediale");
   audioHandler.postDelayed(() -> { if(activeTone==tone) releaseTone(); }, ms+350);
  } catch(Exception e) {
   releaseTone();
   js("KAIROS_AUDIO_ERROR","Audio non disponibile: "+(e.getMessage()==null?"errore Android":e.getMessage()));
  }
 }
 @Override protected void onResume() { super.onResume(); lifecycleGeneration++; audioForeground = true; }
 @Override protected void onPause() { audioForeground = false; lifecycleGeneration++; releaseTone(); js("KAIROS_ONPAUSE", ""); super.onPause(); }
 private Network heltecWifi(URL url) throws Exception {
  ConnectivityManager cm=(ConnectivityManager)getSystemService(CONNECTIVITY_SERVICE);
  byte[] target=InetAddress.getByName(url.getHost()).getAddress();
  if(cm!=null) for(Network net:cm.getAllNetworks()) {
   NetworkCapabilities caps=cm.getNetworkCapabilities(net);
   if(caps==null||!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI))continue;
   LinkProperties props=cm.getLinkProperties(net);
   if(props==null)continue;
   for(LinkAddress la:props.getLinkAddresses()) {
    byte[] addr=la.getAddress().getAddress();int prefix=la.getPrefixLength();
    if(addr.length!=4||target.length!=4||prefix<1||prefix>32)continue;
    boolean match=true;
    for(int bit=0;bit<prefix;bit++) {int mask=1<<(7-bit%8);if((addr[bit/8]&mask)!=(target[bit/8]&mask)){match=false;break;}}
    if(match)return net;
   }
  }
  throw new java.io.IOException("Wi-Fi KAIROS non disponibile · riconnessione in corso");
 }
 public class StartBridge {
  @JavascriptInterface public void playSound(int hz, int ms) { runOnUiThread(() -> playTone(hz,ms)); }
  @JavascriptInterface public void stopSound() { runOnUiThread(() -> releaseTone()); }
  @JavascriptInterface public void request(String action, String bib, String nonce) {
   if(!action.equals("status") && !action.equals("lookup") && !action.equals("confirm")) return;
   if(action.equals("status")) {
    if(statusPending) return;
    statusPending = true;
   }
   final int generation=lifecycleGeneration;
   io.execute(() -> {
    HttpURLConnection connection = null;
    final long requestAt=SystemClock.elapsedRealtime();
    try {
     URL url = new URL("http://192.168.4.1/api/" + action);
     if(!audioForeground||generation!=lifecycleGeneration)return;
     // Resolve the current Wi-Fi network for every request. Never fall back to cellular.
     Network wifi=heltecWifi(url);
     connection=(HttpURLConnection)wifi.openConnection(url,Proxy.NO_PROXY);
     connection.setInstanceFollowRedirects(false);
     connection.setRequestProperty("Connection","close");
     connection.setConnectTimeout(1500);
     connection.setReadTimeout(1500);
     connection.setUseCaches(false);
     if(!action.equals("status")) {
      connection.setRequestMethod("POST");
      connection.setDoOutput(true);
      connection.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
      String payload = "bib=" + URLEncoder.encode(bib, "UTF-8") +
        "&nonce=" + URLEncoder.encode(nonce, "UTF-8");
      byte[] bytes=payload.getBytes(StandardCharsets.UTF_8);
      connection.setFixedLengthStreamingMode(bytes.length);
      try(OutputStream output = connection.getOutputStream()) {
       output.write(bytes);
      }
     }
     int http = connection.getResponseCode();
     if(http != 200) throw new Exception("HTTP " + http + " dalla Heltec");
     StringBuilder data = new StringBuilder();
     try(BufferedReader reader = new BufferedReader(
          new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
      String line;
      while((line = reader.readLine()) != null) {
       data.append(line);
       if(data.length() > 2048) throw new Exception("Risposta troppo grande");
      }
     }
     JSONObject json = new JSONObject(data.toString());
     if(!json.has("ready")) throw new Exception("Protocollo Heltec non compatibile");
     json.put("app_http_ms",SystemClock.elapsedRealtime()-requestAt);
     jsNetwork("KAIROS_ONDATA",json.toString(),generation);
    } catch(Exception e) {
     // Next status poll re-resolves Wi-Fi. Never replay a lookup or confirm POST here.
     jsNetwork("KAIROS_ONERROR",e.getMessage()==null?"Collegamento non disponibile":e.getMessage(),generation);
    } finally {
     if(connection != null) connection.disconnect();
     if(action.equals("status")) statusPending = false;
    }
   });
  }
 }

 @Override protected void onDestroy() {
  audioForeground = false;
  audioHandler.removeCallbacksAndMessages(null);
  releaseTone();
  io.shutdownNow();
  if(web != null) { web.destroy(); web = null; }
  super.onDestroy();
 }
}
