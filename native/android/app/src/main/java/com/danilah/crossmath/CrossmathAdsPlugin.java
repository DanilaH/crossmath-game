package com.danilah.crossmath;

import android.os.*;
import android.util.AtomicFile;
import android.view.ViewTreeObserver;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.danilah.crossmath.ads.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/** Durable optional ads bridge. Explicit demo SDK variant; production remains unavailable. */
@CapacitorPlugin(name="CrossmathAds")
public class CrossmathAdsPlugin extends Plugin {
    private final Handler main=new Handler(Looper.getMainLooper());
    private CrossmathAdProvider provider;
    private volatile AdReceiptJournal journal;
    private volatile AdReceiptJournal.Disk journalDisk;
    private final Map<String,String> undelivered=new ConcurrentHashMap<>();
    private volatile boolean disposed;
    private boolean foreground=true,bannerDesired;
    private NativeBannerHost banner;
    private Show current;
    private ViewTreeObserver.OnWindowFocusChangeListener focus;
    private static final class Show {
        final FullscreenLease lease;final PluginCall call;final String requestId,profileId,kind;
        volatile boolean reserved;
        Show(FullscreenLease l,PluginCall c,String r,String profile,String rewardKind){lease=l;call=c;requestId=r;profileId=profile;kind=rewardKind;}
    }
    // Deliberate SDK integration point. Changing this requires owner approval + native acceptance.
    protected CrossmathAdProvider createProvider(){return AdProviderFactory.create(getContext(),GameStoragePlugin.IO,main);}
    @Override public void load(){
        provider=createProvider();
        focus=hasFocus->reconcileBanner();bridge.getWebView().getViewTreeObserver().addOnWindowFocusChangeListener(focus);
        bridge.getWebView().addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{if(r-l!=or-ol)reconcileBanner();});
        GameStoragePlugin.IO.execute(()->{
            try{
                File directory=new File(getContext().getNoBackupFilesDir(),"crossmath-ads-v2");
                if(!directory.isDirectory()&&!directory.mkdirs())throw new IOException("Journal directory");
                AtomicFile file=new AtomicFile(new File(directory,"receipts.bin"));
                journalDisk=new AdReceiptJournal.Disk(){
                    public byte[] read() throws IOException {
                        try{return file.readFully();}catch(FileNotFoundException error){if(file.getBaseFile().exists()||new File(file.getBaseFile()+".bak").exists())throw error;return null;}
                    }
                    public void replace(byte[] bytes) throws IOException {
                        FileOutputStream out=null;
                        try{out=file.startWrite();out.write(bytes);file.finishWrite(out);out=null;}
                        finally{if(out!=null)file.failWrite(out);}
                    }
                };
                AdReceiptJournal opened=new AdReceiptJournal(journalDisk);
                if(!disposed)journal=opened;
            }catch(Exception error){journal=null;}
            main.post(()->{if(disposed)return;startProvider();statusChanged();});
        });
    }
    private void startProvider(){
        try{provider.start(getActivity(),new CrossmathAdProvider.Events(){
            public void availabilityChanged(){main.post(()->{if(!disposed){statusChanged();reconcileBanner();}});}
            public void recovered(String id,String outcome){persistReceipt(id,outcome);}
            public boolean diagnosticsEnabled(){return !disposed&&hasListeners("adDiagnostic");}
            public void diagnostic(AdDiagnostic.Format format,AdDiagnostic.Phase phase,String operation,AdDiagnostic.Outcome outcome){
                try{if(!disposed&&hasListeners("adDiagnostic")){JSObject e=new JSObject();e.put("format",format.name());e.put("phase",phase.name());e.put("operation",operation);e.put("outcome",outcome.name());notifyListeners("adDiagnostic",e);}}catch(RuntimeException ignored){/* optional diagnostic */}
            }
        });
            // Every journal read shares the same IO owner as late callbacks/AtomicFile writes.
            // In particular, Activity startup must not race another instance's receipt commit.
            GameStoragePlugin.IO.execute(()->{
                try{
                    List<AdReceiptJournal.Receipt> unresolved=journal==null?null:journal.unresolved();
                    main.post(()->{if(!disposed&&unresolved!=null)try{provider.recover(unresolved);}catch(Exception error){/* optional recovery */}});
                }catch(Exception error){/* unknown remains pending; never infer cancellation */}
            });
        }catch(Exception error){/* unavailable, never a gameplay prerequisite */}
    }
    @PluginMethod public void adPrivacy(PluginCall call){main.post(()->call.resolve(privacyStatus()));}
    private JSObject privacyStatus(){
        JSObject result=new JSObject();boolean enabled=provider instanceof DemoPrivacyControl;
        result.put("enabled",enabled);result.put("loaded",enabled&&((DemoPrivacyControl)provider).privacyLoaded());
        if(enabled){DemoPrivacyControl p=(DemoPrivacyControl)provider;result.put("ageRestricted",p.ageRestricted());result.put("consent",p.userConsent());}
        return result;
    }
    @PluginMethod public void saveAdPrivacy(PluginCall call){main.post(()->{
        Boolean age=call.getBoolean("ageRestricted"),consent=call.getBoolean("consent");
        if(disposed||!(provider instanceof DemoPrivacyControl)||age==null||consent==null){call.reject("Explicit advertising choices required");return;}
        ((DemoPrivacyControl)provider).savePrivacy(age,consent,ok->{if(disposed){call.reject("Advertising owner disposed");return;}if(ok)call.resolve(privacyStatus());else call.reject("Advertising choices were not saved");});
    });}
    private boolean active(){return !disposed&&foreground&&getActivity()!=null&&!getActivity().isFinishing()&&getActivity().getWindow().getDecorView().hasWindowFocus();}
    private JSObject status(){
        JSObject state=new JSObject();boolean rewarded=false,interstitial=false,hasBanner=false,bonus=false;
        try{boolean enabled=!disposed&&journal!=null&&provider!=null&&provider.configured();rewarded=enabled&&provider.rewardedReady();interstitial=enabled&&provider.interstitialReady();hasBanner=enabled&&provider.bannerReady();bonus=enabled&&provider.supportsWinBonus();}
        catch(Exception error){rewarded=false;interstitial=false;hasBanner=false;bonus=false;}
        state.put("protocolVersion",4);state.put("rewarded",rewarded);state.put("interstitial",interstitial);state.put("banner",hasBanner);
        JSArray kinds=new JSArray();kinds.put("hint");kinds.put("continue");if(bonus)kinds.put("win-bonus");state.put("rewardKinds",kinds);return state;
    }
    private void statusChanged(){if(!disposed)notifyListeners("availabilityChanged",status());}
    @PluginMethod public void availability(PluginCall call){GameStoragePlugin.IO.execute(this::retryReceipts);main.post(()->{try{if(!disposed)provider.refresh();call.resolve(status());}catch(Exception error){call.reject("Ad availability failed");}});}
    @PluginMethod public void pendingRewards(PluginCall call){GameStoragePlugin.IO.execute(()->{
        try{if(journal==null)throw new IOException();JSArray receipts=new JSArray();for(AdReceiptJournal.Receipt r:journal.pending())receipts.put(event(r));JSObject result=new JSObject();result.put("receipts",receipts);call.resolve(result);}
        catch(Exception error){journal=null;call.reject("Ad receipt recovery unavailable");}
    });}
    @PluginMethod public void acknowledge(PluginCall call){
        String id=call.getString("id"),outcome=call.getString("outcome");
        GameStoragePlugin.IO.execute(()->{try{if(journal==null||id==null||outcome==null)throw new IOException();journal.acknowledge(id,outcome);call.resolve();}catch(Exception error){journal=null;call.reject("Ad acknowledgement failed");}});
    }
    private JSObject event(AdReceiptJournal.Receipt r){JSObject event=new JSObject();event.put("id",r.id);event.put("profileId",r.profileId);event.put("outcome",r.outcome);return event;}
    private void persistReceipt(String id,String outcome){
        if(id==null||!Arrays.asList("earned","cancelled","failed").contains(outcome))return;
        undelivered.merge(id,outcome,(old,next)->"earned".equals(old)?old:next);
        GameStoragePlugin.IO.execute(this::retryReceipts);
    }
    private void retryReceipts(){
        if(journal==null&&journalDisk!=null){try{journal=new AdReceiptJournal(journalDisk);}catch(Exception error){return;}}
        for(Map.Entry<String,String> entry:new HashMap<>(undelivered).entrySet()){
            try{
                if(journal==null)throw new IOException();AdReceiptJournal.Receipt receipt=journal.settle(entry.getKey(),entry.getValue());
                undelivered.remove(entry.getKey(),entry.getValue());
                // Journal commit/readback precedes notification. Failure leaves the request pending.
                main.post(()->{if(!disposed&&!receipt.acknowledged)notifyListeners("rewardSettled",event(receipt));});
            }catch(Exception error){journal=null;return;}
        }
    }
    @PluginMethod public void showRewarded(PluginCall call){main.post(()->safeShow(call,true));}
    @PluginMethod public void showInterstitial(PluginCall call){main.post(()->safeShow(call,false));}
    @PluginMethod public void cancelUnopened(PluginCall call){main.post(()->{
        String id=call.getString("presentationId");Show show=current;boolean opened=show!=null&&show.lease.id.equals(id)&&show.lease.opened();
        if(show!=null&&show.lease.id.equals(id)&&!opened)finish(show,"cancelled");
        JSObject result=new JSObject();result.put("state",opened?"opened":"closed");call.resolve(result);
    });}
    @PluginMethod public void reconcileReward(PluginCall call){main.post(()->{
        String id=call.getString("id"),profile=call.getString("profileId"),kind=call.getString("kind");
        Show show=current;boolean owns=show!=null&&show.requestId!=null&&Objects.equals(show.requestId,id);
        if(owns&&(!Objects.equals(show.profileId,profile)||!Objects.equals(show.kind,kind))){call.reject("Reward request identity mismatch");return;}
        boolean opened=owns&&show.lease.opened();
        // Main owns willOpen: invalidate its lease BEFORE enqueuing the durable fence.
        boolean unopened=owns&&!opened;if(unopened)finish(show,"cancelled");
        GameStoragePlugin.IO.execute(()->{
            try{
                retryReceipts();
                if(journal==null)throw new IOException();
                AdReceiptJournal.Receipt receipt=journal.reconcile(id,profile,kind,unopened);
                main.post(()->{
                    JSObject result=new JSObject();
                    boolean live=current!=null&&Objects.equals(current.requestId,id)&&current.lease.opened();
                    result.put("state",live?"opened":receipt.outcome==null?"unknown":"closed");
                    if(receipt.outcome!=null)result.put("receipt",event(receipt));call.resolve(result);
                });
            }catch(Exception error){journal=null;call.reject("Reward admission recovery unavailable");}
        });
    });}
    private void safeShow(PluginCall call,boolean rewarded){try{show(call,rewarded);}catch(Exception error){if(current!=null&&current.call==call){if(!current.lease.opened())finish(current,"failed");}else resolve(call,"failed");}}
    private void show(PluginCall call,boolean rewarded){
        String presentation=call.getString("presentationId"),id=rewarded?call.getString("id"):null;
        long startBefore=BridgeNumbers.counter(call.getData().opt("startBefore")),remaining=startBefore-System.currentTimeMillis();
        String kind=call.getString("kind"),profile=call.getString("profileId");
        if(current!=null||!active()||journal==null||!provider.configured()||remaining<=0||remaining>1500||presentation==null||presentation.isEmpty()||
          (rewarded? !provider.rewardedReady()||!Arrays.asList("hint","continue","win-bonus").contains(kind)||"win-bonus".equals(kind)&&!provider.supportsWinBonus():!provider.interstitialReady())){
            if(rewarded&&journal!=null){GameStoragePlugin.IO.execute(()->{try{journal.reserve(id,profile,kind);persistReceipt(id,"failed");}catch(Exception error){/* Do not overwrite a pre-existing request. */}});}
            resolve(call,"unavailable");return;
        }
        Show show=new Show(new FullscreenLease(presentation,SystemClock.elapsedRealtime()+remaining),call,id,profile,kind);current=show;reconcileBanner();
        Runnable begin=()->{
            if(disposed||current!=show||!active()||show.lease.terminal()||show.lease.expire(SystemClock.elapsedRealtime())){if(show.reserved)persistReceipt(id,"failed");finish(show,"unavailable");return;}
            CrossmathAdProvider.Fullscreen callbacks=new CrossmathAdProvider.Fullscreen(){
                public boolean willOpen(){
                    // SDK integration must call on main, immediately before show. Reject stale ownership.
                    if(Looper.myLooper()!=Looper.getMainLooper()||current!=show||!show.lease.willOpen(SystemClock.elapsedRealtime(),active()))return false;
                    JSObject event=new JSObject();event.put("presentationId",presentation);notifyListeners("fullscreenOpened",event);reconcileBanner();return true;
                }
                private void diagnostic(AdDiagnostic.Phase phase){try{if(!disposed&&show.lease.opened()&&hasListeners("adDiagnostic")){JSObject e=new JSObject();e.put("format",rewarded?"rewarded":"interstitial");e.put("phase",phase.name());e.put("operation",presentation);e.put("outcome",phase==AdDiagnostic.Phase.reward_callback?"earned":"none");notifyListeners("adDiagnostic",e);}}catch(RuntimeException ignored){/* optional diagnostic */}}
                public void shown(){if(current==show)diagnostic(AdDiagnostic.Phase.shown);}
                public void impression(){if(current==show)diagnostic(AdDiagnostic.Phase.impression);}
                public void earned(){if(rewarded&&show.lease.opened()){diagnostic(AdDiagnostic.Phase.reward_callback);persistReceipt(id,"earned");}}
                public void closed(){main.post(()->finish(show,show.lease.opened()?"shown":"cancelled"));}
                public void failed(){main.post(()->finish(show,show.lease.opened()?"shown":"failed"));}
                public void terminal(FullscreenOutcome outcome){main.post(()->finish(show,outcome.result,outcome.evidence));}
            };
            try{if(rewarded)provider.showRewarded(id,kind,callbacks);else provider.showInterstitial(callbacks);}
            catch(Exception error){if(!show.lease.opened())finish(show,"failed");/* admitted exception is unknown, not dismissal */}
        };
        main.postDelayed(()->{if(current==show&&show.lease.expire(SystemClock.elapsedRealtime()))finish(show,"unavailable");},remaining);
        if(rewarded){
            GameStoragePlugin.IO.execute(()->{
                try{journal.reserve(id,profile,kind);show.reserved=true;journal.arm(id);main.post(begin);}
                catch(Exception error){journal=null;main.post(()->finish(show,"failed"));}
            });
        }else begin.run();
    }
    private void finish(Show show,String outcome){
        finish(show,outcome,null);
    }
    private void finish(Show show,String outcome,String evidence){
        if(current!=show)return;
        show.lease.finish();current=null;
        // A terminal no-reward receipt is revisable by an honest late earned callback.
        if(show.requestId!=null&&show.reserved)persistReceipt(show.requestId,"cancelled".equals(outcome)||"shown".equals(outcome)?"cancelled":"failed");
        JSObject closed=new JSObject();closed.put("presentationId",show.lease.id);closed.put("result",outcome);if(evidence!=null)closed.put("evidence",evidence);notifyListeners("fullscreenClosed",closed);
        JSObject reply=new JSObject();reply.put("result",outcome);if(evidence!=null)reply.put("evidence",evidence);show.call.resolve(reply);reconcileBanner();statusChanged();
    }
    private void resolve(PluginCall call,String outcome){JSObject result=new JSObject();result.put("result",outcome);call.resolve(result);}
    @PluginMethod public void setBanner(PluginCall call){main.post(()->{
        try{bannerDesired=Boolean.TRUE.equals(call.getBoolean("visible",false));reconcileBanner();call.resolve();}
        catch(Exception error){call.reject("Banner intent failed");}
    });}
    private void reconcileBanner(){
        if(provider==null)return;
        try{
            boolean visible=bannerDesired&&active()&&current==null&&journal!=null&&provider.configured()&&provider.bannerReady();
            if(visible){if(banner==null)banner=new NativeBannerHost(bridge.getWebView(),this::reconcileBanner);visible=banner.width()>0&&banner.apply(provider.banner(banner.width()));}
            else if(banner!=null)banner.hide();
            provider.bannerVisible(visible);
        }catch(Exception error){if(banner!=null)banner.hide();}
    }
    @Override protected void handleOnPause(){foreground=false;reconcileBanner();if(current!=null&&!current.lease.opened())finish(current,"cancelled");}
    @Override protected void handleOnResume(){foreground=true;reconcileBanner();statusChanged();}
    @Override protected void handleOnDestroy(){
        disposed=true;foreground=false;
        if(current!=null){Show show=current;current=null;show.lease.finish();resolve(show.call,"cancelled");}
        if(focus!=null&&bridge.getWebView().getViewTreeObserver().isAlive())bridge.getWebView().getViewTreeObserver().removeOnWindowFocusChangeListener(focus);
        if(banner!=null)banner.dispose();provider.dispose();
    }
}
