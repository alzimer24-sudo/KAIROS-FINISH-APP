package it.kairos.finish;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.net.Uri;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import org.json.JSONObject;
import java.net.HttpURLConnection;
import java.net.URL;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends Activity {
  private WebView web;
  private static final int PICK_CSV = 10;
  private static final int SAVE_CSV = 11;
  private ValueCallback<Uri[]> chooserCallback;
  private String pendingCsv;
  private final ExecutorService io = Executors.newSingleThreadExecutor();
  private final ExecutorService cloudIo = Executors.newSingleThreadExecutor();
  private final AtomicBoolean cloudBusy = new AtomicBoolean(false);
  private volatile String cloudToken = null;
  private String oauthVerifier, oauthRequest;
  private long oauthStarted;
  private static final String CLOUD_REDIRECT = "it.kairos.finish://auth/callback";
  private static final String CLOUD_URL = "https://scjjjawgzmftsyetthip.supabase.co";
  private static final String CLOUD_KEY = "sb_publishable_yBhAeCtKVXmHC6f2R8v6ag_mYFv5Wau";
  private final AtomicBoolean fetching = new AtomicBoolean(false);

  @Override public void onCreate(Bundle state) {
    super.onCreate(state);
    web = new WebView(this);
    web.getSettings().setJavaScriptEnabled(true);
    web.getSettings().setDomStorageEnabled(true);
    web.getSettings().setAllowFileAccess(true);
    web.getSettings().setAllowFileAccessFromFileURLs(false);
    web.getSettings().setAllowUniversalAccessFromFileURLs(false);
    web.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    web.addJavascriptInterface(new HeltecBridge(), "AndroidHeltec");
    web.addJavascriptInterface(new CloudBridge(), "AndroidCloud");
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
        return !url.startsWith("file:///android_asset/");
      }
      @Override public boolean shouldOverrideUrlLoading(WebView view, android.webkit.WebResourceRequest req) {
        return !req.getUrl().toString().startsWith("file:///android_asset/");
      }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
        if (chooserCallback != null) chooserCallback.onReceiveValue(null);
        chooserCallback = callback;
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
        intent.setType("*/*");
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        startActivityForResult(Intent.createChooser(intent, "Importa concorrenti CSV"), PICK_CSV);
        return true;
      }
    });
    setContentView(web);
    web.loadUrl("file:///android_asset/index.html");
  }

  private void sendJs(String function, String arg) {
    runOnUiThread(() -> {
      if(web != null) web.evaluateJavascript("window." + function + "(" + JSONObject.quote(arg) + ")", null);
    });
  }

  // Cloud credentials stay in process memory, never in localStorage or the Heltec transport.
  private void cloudReply(String id, int status, String data) {
    try {
      JSONObject result=new JSONObject();
      result.put("id",id);result.put("status",status);result.put("data",data);
      sendJs("KAIROS_CLOUD_REPLY",result.toString());
    } catch(Exception ignored) {}
  }
  private static String base64Url(byte[] bytes) {
    return android.util.Base64.encodeToString(bytes, android.util.Base64.URL_SAFE | android.util.Base64.NO_PADDING | android.util.Base64.NO_WRAP);
  }
  private void beginGoogle(String id) {
    runOnUiThread(()->{
      try {
        if(cloudBusy.get()){cloudReply(id,409,"Operazione Cloud in corso");return;}
        if(oauthRequest!=null)cloudReply(oauthRequest,400,"Accesso precedente annullato");
        cloudToken=null;
        byte[] random=new byte[32];new java.security.SecureRandom().nextBytes(random);
        oauthVerifier=base64Url(random);oauthRequest=id;oauthStarted=android.os.SystemClock.elapsedRealtime();
        String challenge=base64Url(java.security.MessageDigest.getInstance("SHA-256").digest(oauthVerifier.getBytes(StandardCharsets.US_ASCII)));
        Uri target=Uri.parse(CLOUD_URL+"/auth/v1/authorize").buildUpon()
          .appendQueryParameter("provider","google")
          .appendQueryParameter("redirect_to",CLOUD_REDIRECT)
          .appendQueryParameter("code_challenge",challenge)
          .appendQueryParameter("code_challenge_method","s256")
          .appendQueryParameter("prompt","select_account").build();
        startActivity(new Intent(Intent.ACTION_VIEW,target));
      }catch(Exception e){oauthVerifier=null;oauthRequest=null;cloudReply(id,0,"Impossibile aprire Google");}
    });
  }
  @Override protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    Uri uri=intent.getData();
    if(uri==null||!"it.kairos.finish".equals(uri.getScheme())||!"auth".equals(uri.getHost())||!"/callback".equals(uri.getPath()))return;
    String verifier=oauthVerifier,id=oauthRequest;
    oauthVerifier=null;oauthRequest=null;
    if(id==null||verifier==null)return;
    String code=uri.getQueryParameter("code");
    if(code==null||code.isEmpty()||code.length()>2048||android.os.SystemClock.elapsedRealtime()-oauthStarted>600000){
      cloudReply(id,400,"Accesso Google annullato o scaduto");return;
    }
    try{
      JSONObject payload=new JSONObject();payload.put("auth_code",code);payload.put("code_verifier",verifier);
      performCloud(id,"exchange",payload.toString());
    }catch(Exception e){cloudReply(id,400,"Accesso Google non riuscito");}
  }
  public class CloudBridge {
    @JavascriptInterface public void request(String id, String action, String body) {
      if(id==null||id.length()>80||action==null||body==null)return;
      if("google".equals(action)){beginGoogle(id);return;}
      if("logout".equals(action))runOnUiThread(()->{oauthVerifier=null;oauthRequest=null;});
      if(!"groups".equals(action)&&!"license".equals(action)&&!"logout".equals(action))return;
      performCloud(id,action,body);
    }
  }
  private void performCloud(String id, String action, String body) {
      if(id==null || id.length()>80 || action==null || body==null || body.length()>2000000) return;
      if(!cloudBusy.compareAndSet(false,true)){cloudReply(id,409,"Operazione Cloud gia in corso");return;}
      cloudIo.submit(()->{
        HttpURLConnection con=null;
        try {
          if("logout".equals(action)){cloudToken=null;cloudReply(id,200,"{}");return;}
          String path;
          boolean post=true;
          switch(action){
            case "exchange": path="/auth/v1/token?grant_type=pkce";cloudToken=null;break;
            case "groups": path="/rest/v1/kairos_groups?select=id,name,organization_id,kairos_organizations(name)&order=name.asc";post=false;break;
            case "license": path="/rest/v1/rpc/kairos_license_status";break;
            default: cloudReply(id,400,"Operazione non disponibile");return;
          }
          if(!"exchange".equals(action)&&cloudToken==null){cloudReply(id,401,"Accedi nuovamente");return;}
          ConnectivityManager cm=(ConnectivityManager)getSystemService(CONNECTIVITY_SERVICE);
          Network internet=null;
          if(cm!=null){
            Network active=cm.getActiveNetwork();
            NetworkCapabilities cap=active==null?null:cm.getNetworkCapabilities(active);
            if(cap!=null&&cap.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)&&cap.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) internet=active;
            if(internet==null)for(Network n:cm.getAllNetworks()){
              cap=cm.getNetworkCapabilities(n);
              if(cap!=null&&cap.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)&&cap.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)){internet=n;break;}
            }
          }
          if(internet==null){cloudReply(id,0,"Internet non disponibile");return;}
          con=(HttpURLConnection)internet.openConnection(new URL(CLOUD_URL+path));
          con.setInstanceFollowRedirects(false);con.setConnectTimeout(12000);con.setReadTimeout(30000);con.setUseCaches(false);
          con.setRequestProperty("apikey",CLOUD_KEY);
          con.setRequestProperty("Accept","application/json");
          if(!"exchange".equals(action))con.setRequestProperty("Authorization","Bearer "+cloudToken);
          if(post){
            con.setRequestMethod("POST");con.setDoOutput(true);con.setRequestProperty("Content-Type","application/json");
            byte[] bytes=body.getBytes(StandardCharsets.UTF_8);
            con.setFixedLengthStreamingMode(bytes.length);
            try(OutputStream out=con.getOutputStream()){out.write(bytes);}
          }
          int status=con.getResponseCode();
          StringBuilder data=new StringBuilder();
          java.io.InputStream input=status>=200&&status<300?con.getInputStream():con.getErrorStream();
          if(input!=null)try(BufferedReader reader=new BufferedReader(new InputStreamReader(input,StandardCharsets.UTF_8))){
            char[] buf=new char[4096];for(int n;(n=reader.read(buf))!=-1;){data.append(buf,0,n);if(data.length()>2000000)throw new Exception("Risposta eccessiva");}
          }
          if("exchange".equals(action)){
            if(status>=200&&status<300){
              JSONObject json=new JSONObject(data.toString());
              String token=json.optString("access_token","");
              if(token.isEmpty())throw new Exception("Token mancante");
              cloudToken=token;
              JSONObject safe=new JSONObject();safe.put("email",json.getJSONObject("user").optString("email",""));
              cloudReply(id,status,safe.toString());
            }else cloudReply(id,status,"Accesso Google non riuscito. Riprova.");
          }else{
            if(status==401)cloudToken=null;
            cloudReply(id,status,data.toString());
          }
        } catch(Exception e){cloudReply(id,0,"Connessione Cloud non riuscita");}
        finally{if(con!=null)con.disconnect();cloudBusy.set(false);}
      });
  }

  public class HeltecBridge {
    @JavascriptInterface public void requestTempo() {
      if (!fetching.compareAndSet(false, true)) return;
      io.submit(() -> {
        HttpURLConnection con = null;
        try {
          URL url = new URL("http://192.168.4.1/api/tempo");
          ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
          Network wifi = null;
          if(cm != null) for(Network net : cm.getAllNetworks()) {
            NetworkCapabilities cap = cm.getNetworkCapabilities(net);
            if(cap != null && cap.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) { wifi=net; break; }
          }
          con = (HttpURLConnection) (wifi == null ? url.openConnection() : wifi.openConnection(url));
          con.setConnectTimeout(1400);
          con.setReadTimeout(1400);
          con.setUseCaches(false);
          if(con.getResponseCode() != 200) throw new Exception("HTTP " + con.getResponseCode());
          StringBuilder content = new StringBuilder();
          try(BufferedReader reader=new BufferedReader(new InputStreamReader(con.getInputStream(),StandardCharsets.UTF_8))) {
            for(String line; (line=reader.readLine()) != null;) {
              content.append(line);
              if(content.length()>512) throw new Exception("Risposta eccessiva");
            }
          }
          JSONObject json = new JSONObject(content.toString());
          if(!json.has("state") || !json.has("us")) throw new Exception("Formato inatteso");
          sendJs("KAIROS_HELTEC_ONDATA",content.toString());
        } catch(Exception e) {
          sendJs("KAIROS_HELTEC_ONERROR","Nessuna risposta dalla Heltec FINISH");
        } finally {
          if(con != null) con.disconnect();
          fetching.set(false);
        }
      });
    }
    @JavascriptInterface public void requestControl(String endpoint, String body) {
      if (!endpoint.equals("lookup") && !endpoint.equals("training") && !endpoint.equals("training/permit") && !endpoint.equals("classifica")) return;
      io.submit(() -> {
        HttpURLConnection con = null;
        try {
          URL url = new URL("http://192.168.4.1/api/" + endpoint);
          ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
          Network wifi = null;
          if(cm != null) for(Network net : cm.getAllNetworks()) {
            NetworkCapabilities cap = cm.getNetworkCapabilities(net);
            if(cap != null && cap.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) { wifi=net; break; }
          }
          if(wifi==null) throw new Exception("Wi-Fi assente");
          con=(HttpURLConnection)wifi.openConnection(url);
          con.setConnectTimeout(1400); con.setReadTimeout(1400); con.setUseCaches(false);
          if(!body.isEmpty()){
            con.setRequestMethod("POST"); con.setDoOutput(true);
            con.setRequestProperty("Content-Type","application/x-www-form-urlencoded");
            try(OutputStream out=con.getOutputStream()){out.write(body.getBytes(StandardCharsets.UTF_8));}
          }
          int status=con.getResponseCode();
          StringBuilder data=new StringBuilder();
          if(status==200) try(BufferedReader reader=new BufferedReader(new InputStreamReader(con.getInputStream(),StandardCharsets.UTF_8))){
            for(String line;(line=reader.readLine())!=null;){data.append(line);if(data.length()>40000)throw new Exception("Risposta eccessiva");}
          }
          JSONObject result=new JSONObject();result.put("endpoint",endpoint);result.put("post",!body.isEmpty());result.put("status",status);result.put("data",data.toString());
          sendJs("KAIROS_CONTROL",result.toString());
        }catch(Exception e){
          try{JSONObject result=new JSONObject();result.put("endpoint",endpoint);result.put("post",!body.isEmpty());result.put("status",0);sendJs("KAIROS_CONTROL",result.toString());}catch(Exception ignored){}
        }finally{if(con!=null)con.disconnect();}
      });
    }
    @JavascriptInterface public void exportCsv(String filename,String content) {
      runOnUiThread(() -> {
        pendingCsv=content;
        Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("text/csv");
        intent.putExtra(Intent.EXTRA_TITLE,filename.replaceAll("[^a-zA-Z0-9._-]","_"));
        startActivityForResult(intent,SAVE_CSV);
      });
    }
  }

  @Override protected void onActivityResult(int requestCode,int resultCode,Intent data) {
    super.onActivityResult(requestCode,resultCode,data);
    if(requestCode==PICK_CSV && chooserCallback!=null) {
      chooserCallback.onReceiveValue(resultCode==RESULT_OK && data!=null && data.getData()!=null ? new Uri[]{data.getData()} : null);
      chooserCallback=null;
    }
    if(requestCode==SAVE_CSV && resultCode==RESULT_OK && data!=null && data.getData()!=null && pendingCsv!=null) {
      try(OutputStream out=getContentResolver().openOutputStream(data.getData())) {
        if(out!=null) out.write(pendingCsv.getBytes(StandardCharsets.UTF_8));
      } catch(Exception ignored) {}
      pendingCsv=null;
    }
  }
  @Override public void onBackPressed() {
    if(web!=null && web.canGoBack()) web.goBack(); else super.onBackPressed();
  }
  @Override protected void onDestroy() {
    io.shutdownNow();
    cloudIo.shutdownNow();
    cloudToken=null;
    if(web!=null) web.destroy();
    super.onDestroy();
  }
}
