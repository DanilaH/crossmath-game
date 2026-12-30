package com.danilah.crossmath;

import android.os.*;
import android.util.AtomicFile;
import android.view.ViewTreeObserver;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.graphics.Rect;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.danilah.crossmath.ads.*;
import static com.danilah.crossmath.ads.QaFullscreenTrace.*;
import static com.danilah.crossmath.ads.QaFullscreenTrace.Step.*;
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
    private final RewardFocusEpoch rewardFocus=new RewardFocusEpoch();
    private NativeBannerHost banner;
    private boolean ime;
    private String bannerReason;
    // Read-only local support snapshot; no collection or SDK work is initiated by it.
    private String providerStartState="not_started",providerHealthReason="not_started",bannerHealthReason="not_evaluated";
    private Rect inlineBounds;
    private View inlineView;
    private int inlineBaseWidth,inlineBaseHeight;
    private String inlineRejection;

    private static volatile CrossmathAdsPlugin foregroundOwner;
    private volatile Show current;
    private int qaAttemptCount;
    private QaFullscreenTrace newQaTrace(boolean rewarded){
        if(!BuildConfig.QA_FULLSCREEN_TRACE||BuildConfig.STORE_RELEASE||!rewarded||qaAttemptCount>=8)return null;
        qaAttemptCount++;
        try{return new QaFullscreenTrace();}catch(RuntimeException ignored){return null;}
    }
    // No log or formatting on the admission path. Only fixed enums/counters after existing decisions.
    private static void qaEmit(QaFullscreenTrace trace){
        if(!BuildConfig.QA_FULLSCREEN_TRACE||BuildConfig.STORE_RELEASE||trace==null)return;
        try{QaFullscreenTrace.Snapshot s=trace.snapshotForEmission();if(s!=null)android.util.Log.i("CrossmathAdsQA","admission "+s);}catch(RuntimeException ignored){}
    }
    static boolean fullscreenInProgress(){CrossmathAdsPlugin owner=foregroundOwner;return owner!=null&&owner.current!=null;}
    private ViewTreeObserver.OnWindowFocusChangeListener focus;
    private final ViewTreeObserver.OnPreDrawListener imeObserver=()->{
        WindowInsetsCompat insets=ViewCompat.getRootWindowInsets(getActivity().getWindow().getDecorView());
        boolean shown=insets!=null&&insets.isVisible(WindowInsetsCompat.Type.ime());
        if(shown!=ime){ime=shown;reconcileBanner();}
        return true;
    };
    private static final class Show {
        final FullscreenLease lease;final PluginCall call;final String requestId,profileId,kind;
        volatile boolean reserved;
        volatile String unopenedReceiptOutcome="failed";
        final QaFullscreenTrace qa;
        Show(FullscreenLease l,PluginCall c,String r,String profile,String rewardKind,QaFullscreenTrace trace){lease=l;call=c;requestId=r;profileId=profile;kind=rewardKind;qa=trace;}
    }
    // Deliberate SDK integration point. Changing this requires owner approval + native acceptance.
    protected CrossmathAdProvider createProvider(){return AdProviderFactory.create(getContext(),GameStoragePlugin.IO,main);}
    @Override public void load(){
        MainActivity activity=getActivity() instanceof MainActivity ? (MainActivity)getActivity() : null;
        if(activity!=null)activity.qaMark("ads.load.begin");
        foregroundOwner=this;
        provider=createProvider();
        providerStartState="created";providerHealthReason="created";
        focus=hasFocus->{
            if(!hasFocus){
                rewardFocus.invalidate();
                if(current!=null&&current.requestId!=null&&!current.lease.opened()){note(current.qa,OWNER_FOCUS_LOST);finish(current,"cancelled");}
            }
            if(hasFocus)refreshProvider();
            reconcileBanner();statusChanged();
        };bridge.getWebView().getViewTreeObserver().addOnWindowFocusChangeListener(focus);
        bridge.getWebView().getViewTreeObserver().addOnPreDrawListener(imeObserver);
        bridge.getWebView().addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{if(r-l!=or-ol||b-t!=ob-ot){inlineBounds=null;hideInline();reconcileBanner();}});
        main.post(()->{if(!disposed)startProvider();});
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
            if(isDemoProvider())android.util.Log.i("CrossmathAdsDemo",journal!=null?"journal.available":"journal.unavailable");
            main.post(()->{if(!disposed){statusChanged();reconcileBanner();}});
        });
        if(activity!=null)activity.qaMark("ads.load.end");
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
            providerStartState="started";providerHealthReason="started";
            // Every journal read shares the same IO owner as late callbacks/AtomicFile writes.
            // In particular, Activity startup must not race another instance's receipt commit.
            GameStoragePlugin.IO.execute(()->{
                try{
                    List<AdReceiptJournal.Receipt> unresolved=journal==null?null:journal.unresolved();
                    main.post(()->{if(!disposed&&unresolved!=null)try{provider.recover(unresolved);}catch(Exception error){/* optional recovery */}});
                }catch(Exception error){/* unknown remains pending; never infer cancellation */}
            });
        }catch(Exception error){providerStartState="start_failed";providerHealthReason="start_failed";/* unavailable, never a gameplay prerequisite */}
    }
    private boolean isDemoProvider(){return provider!=null&&provider.name().startsWith("yandex-demo-");}
    private void refreshProvider(){
        if(disposed||!foreground||provider==null)return;
        try{provider.refresh();providerHealthReason="refresh_ok";}catch(RuntimeException error){
            providerHealthReason="refresh_failed";
            if(isDemoProvider())android.util.Log.i("CrossmathAdsDemo","sdk.refresh_failed");
        }
    }
    private boolean active(){return !disposed&&foreground&&getActivity()!=null&&!getActivity().isFinishing()&&getActivity().getWindow().getDecorView().hasWindowFocus();}
    private boolean rewardFocusMatches(Object token){return foregroundOwner==this&&rewardFocus.matches(token);}
    private JSObject status(){
        JSObject state=new JSObject();boolean rewarded=false,interstitial=false,hasBanner=false,bonus=false,store=false;
        try{boolean enabled=!disposed&&provider!=null&&provider.configured();
            boolean canGrant=enabled&&journal!=null;
            rewarded=canGrant&&provider.rewardedReady();interstitial=enabled&&provider.interstitialReady();
            hasBanner=enabled&&provider.bannerReady();bonus=canGrant&&provider.supportsWinBonus();store=canGrant&&provider.supportsStore();}
        catch(Exception error){providerHealthReason="status_failed";rewarded=false;interstitial=false;hasBanner=false;bonus=false;store=false;}
        state.put("protocolVersion",4);state.put("rewarded",rewarded);state.put("interstitial",interstitial);state.put("banner",hasBanner);
        state.put("rewardFocusGuard",true);
        if(active()&&foregroundOwner==this)state.put("rewardFocusToken",rewardFocus.token());
        JSArray kinds=new JSArray();kinds.put("hint");kinds.put("continue");if(bonus)kinds.put("win-bonus");if(store){kinds.put("store-hint");kinds.put("store-coin");}state.put("rewardKinds",kinds);return state;
    }
    private void statusChanged(){if(!disposed)notifyListeners("availabilityChanged",status());}
    @PluginMethod public void availability(PluginCall call){GameStoragePlugin.IO.execute(this::retryReceipts);main.post(()->{try{if(!disposed){provider.refresh();providerHealthReason="refresh_ok";}call.resolve(status());}catch(Exception error){providerHealthReason="refresh_failed";call.reject("Ad availability failed");}});}
    /** Explicit read-only local snapshot. Never refreshes, loads, shows or sends an event. */
    @PluginMethod public void adHealth(PluginCall call){main.post(()->{
        AdHealth.Snapshot snapshot;
        String reason=disposed?"disposed":providerHealthReason;
        try{snapshot=provider==null?AdHealth.empty():provider.healthSnapshot();}
        catch(RuntimeException error){snapshot=AdHealth.empty();reason="snapshot_failed";}
        JSObject result=new JSObject();
        result.put("scope","owner_lifetime");result.put("sdkInit",snapshot.init().name());
        result.put("providerReady",!disposed&&snapshot.ownerReady());
        result.put("providerStartState",providerStartState);result.put("providerLastOperation",reason);result.put("foreground",foreground&&!disposed);
        result.put("bannerReason",bannerHealthReason);
        JSObject formats=new JSObject();
        for(AdDiagnostic.Format f:AdDiagnostic.Format.values()){
            AdHealth.Count c=snapshot.formats().get(f);
            JSObject row=new JSObject();
            row.put("attempted",c.attempted());row.put("loaded",c.loaded());
            row.put("failed",c.failed());row.put("timedOut",c.timedOut());
            row.put("exceptions",c.exceptions());row.put("lastResult",c.last().name());
            formats.put(f.name(),row);
        }
        result.put("formats",formats);call.resolve(result);
    });}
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
        if(show!=null&&show.lease.id.equals(id)&&!opened){note(show.qa,CANCEL_UNOPENED);finish(show,"cancelled");}
        JSObject result=new JSObject();result.put("state",opened?"opened":"closed");call.resolve(result);
    });}
    @PluginMethod public void reconcileReward(PluginCall call){main.post(()->{
        String id=call.getString("id"),profile=call.getString("profileId"),kind=call.getString("kind");
        Show show=current;boolean owns=show!=null&&show.requestId!=null&&Objects.equals(show.requestId,id);
        if(owns&&(!Objects.equals(show.profileId,profile)||!Objects.equals(show.kind,kind))){call.reject("Reward request identity mismatch");return;}
        boolean opened=owns&&show.lease.opened();
        // Main owns willOpen: invalidate its lease BEFORE enqueuing the durable fence.
        boolean unopened=owns&&!opened;if(unopened){note(show.qa,RECONCILE_UNOPENED);finish(show,"cancelled");}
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
    private void safeShow(PluginCall call,boolean rewarded){
        QaFullscreenTrace qa=newQaTrace(rewarded);note(qa,ENTER);
        try{show(call,rewarded,qa);}catch(Exception error){
            note(qa,SHOW_EXCEPTION);
            if(current!=null&&current.call==call){if(!current.lease.opened())finish(current,"failed");}else resolve(call,"failed");
            qaEmit(qa);
        }
    }
    private boolean qaExpire(Show s,long now,boolean begin){
        boolean expired=s.lease.expire(now);
        if(s.qa!=null&&begin){note(s.qa,BEGIN_LEASE);note(s.qa,s.lease.qaBudget(now));}
        if(expired)note(s.qa,begin?BEGIN_EXPIRED:PREOPEN_TIMEOUT);
        return expired;
    }
    private boolean qaWillOpen(Show s,long now,boolean foreground){
        boolean allowed=s.lease.willOpen(now,foreground);
        if(s.qa!=null){
            note(s.qa,ADMIT_LEASE);note(s.qa,s.lease.qaBudget(now));
            note(s.qa,allowed?ADMIT_GRANTED:ADMIT_REFUSED);
            if(!allowed){if(!foreground)note(s.qa,ADMIT_INACTIVE);if(s.lease.terminal())note(s.qa,ADMIT_TERMINAL);if(s.lease.opened())note(s.qa,ADMIT_ALREADY_OPEN);}
        }
        return allowed;
    }
    private void show(PluginCall call,boolean rewarded,QaFullscreenTrace qa){
        String presentation=call.getString("presentationId"),id=rewarded?call.getString("id"):null;
        long startBefore=BridgeNumbers.counter(call.getData().opt("startBefore")),remaining=startBefore-System.currentTimeMillis();
        String kind=call.getString("kind"),profile=call.getString("profileId");
        Object focusToken=rewarded?call.getData().opt("rewardFocusToken"):null;
        if(qa!=null){note(qa,"win-bonus".equals(kind)?WIN_BONUS:OTHER_REWARD);note(qa,INPUT_LEASE);note(qa,budget(remaining,rewarded));}
        if(reject(qa,current!=null,GATE_BUSY)||reject(qa,!active(),GATE_INACTIVE)||reject(qa,rewarded&&journal==null,GATE_JOURNAL)||reject(qa,!provider.configured(),GATE_CONFIG)||
          reject(qa,remaining<=0,GATE_EXPIRED)||reject(qa,remaining>FullscreenLease.maxWindow(rewarded),GATE_OVER_LIMIT)||reject(qa,presentation==null||presentation.isEmpty(),GATE_PRESENTATION)||
          reject(qa,rewarded&&!rewardFocusMatches(focusToken),GATE_FOCUS_STALE)||
          (rewarded? reject(qa,!provider.rewardedReady(),GATE_NOT_READY)||reject(qa,!provider.supportsReward(kind),GATE_UNSUPPORTED):!provider.interstitialReady())){
            if(rewarded&&journal!=null){GameStoragePlugin.IO.execute(()->{try{journal.reserve(id,profile,kind);persistReceipt(id,"failed");}catch(Exception error){/* Do not overwrite a pre-existing request. */}});}
            resolve(call,"unavailable");qaEmit(qa);return;
        }
        note(qa,GATE_ACCEPT);
        Show show=new Show(new FullscreenLease(presentation,SystemClock.elapsedRealtime()+remaining,rewarded),call,id,profile,kind,qa);current=show;note(qa,CURRENT_RESERVED);reconcileBanner();
        Runnable begin=()->{
            note(qa,BEGIN_ENTER);
            if(reject(qa,disposed,BEGIN_DISPOSED)||reject(qa,current!=show,BEGIN_STALE)||reject(qa,rewarded&&!rewardFocusMatches(focusToken),BEGIN_FOCUS_STALE)||reject(qa,!active(),BEGIN_INACTIVE)||reject(qa,show.lease.terminal(),BEGIN_TERMINAL)||qaExpire(show,SystemClock.elapsedRealtime(),true)){if(show.reserved)persistReceipt(id,show.unopenedReceiptOutcome);finish(show,"unavailable");return;}
            note(qa,BEGIN_ACCEPT);
            CrossmathAdProvider.Fullscreen callbacks=new CrossmathAdProvider.Fullscreen(){
                public boolean willOpen(){
                    // SDK integration must call on main, immediately before show. Reject stale ownership.
                    if(reject(qa,Looper.myLooper()!=Looper.getMainLooper(),ADMIT_WRONG_THREAD)||reject(qa,current!=show,ADMIT_STALE)||reject(qa,rewarded&&!rewardFocusMatches(focusToken),ADMIT_FOCUS_STALE)||!qaWillOpen(show,SystemClock.elapsedRealtime(),active()))return false;
                    JSObject event=new JSObject();event.put("presentationId",presentation);notifyListeners("fullscreenOpened",event);reconcileBanner();return true;
                }
                private void diagnostic(AdDiagnostic.Phase phase){try{if(!disposed&&show.lease.opened()&&hasListeners("adDiagnostic")){JSObject e=new JSObject();e.put("format",rewarded?"rewarded":"interstitial");e.put("phase",phase.name());e.put("operation",presentation);e.put("outcome",phase==AdDiagnostic.Phase.reward_callback?"earned":"none");notifyListeners("adDiagnostic",e);}}catch(RuntimeException ignored){/* optional diagnostic */}}
                public void qaStep(QaFullscreenTrace.Step step){note(qa,step);}
                public void shown(){if(current==show)diagnostic(AdDiagnostic.Phase.shown);}
                public void impression(){if(current==show)diagnostic(AdDiagnostic.Phase.impression);}
                public void earned(){if(rewarded&&show.lease.opened()){diagnostic(AdDiagnostic.Phase.reward_callback);persistReceipt(id,"earned");}}
                public void closed(){main.post(()->finish(show,show.lease.opened()?"shown":"cancelled"));}
                public void failed(){main.post(()->finish(show,show.lease.opened()?"shown":"failed"));}
                public void terminal(FullscreenOutcome outcome){main.post(()->finish(show,outcome.result,outcome.evidence));}
            };
            try{if(rewarded)provider.showRewarded(id,kind,callbacks);else provider.showInterstitial(callbacks);note(qa,PROVIDER_RETURNED);}
            catch(Exception error){note(qa,PROVIDER_EXCEPTION);if(!show.lease.opened())finish(show,"failed");/* admitted exception is unknown, not dismissal */}
            qaEmit(qa);
        };
        main.postDelayed(()->{if(current==show&&qaExpire(show,SystemClock.elapsedRealtime(),false))finish(show,"unavailable");},remaining);
        if(rewarded){
            GameStoragePlugin.IO.execute(()->{
                try{
                    note(qa,RESERVE_ENTER);journal.reserve(id,profile,kind);show.reserved=true;note(qa,RESERVE_OK);
                    // A slow reserve may finish after the main-thread lease was cancelled
                    // or its deadline passed. Never arm a request already known unopened.
                    if(!prepareStillAllowed(show,id,qa))return;
                    note(qa,ARM_ENTER);journal.arm(id);note(qa,ARM_OK);
                    // Native cancellation may occur during the arm's durable I/O.
                    // Once that commit completes, fence the known unopened request
                    // rather than enqueueing even a stale provider entry.
                    if(!prepareStillAllowed(show,id,qa))return;
                    note(qa,BEGIN_ENQUEUE);main.post(begin);
                }
                catch(Exception error){note(qa,JOURNAL_EXCEPTION);journal=null;main.post(()->finish(show,"failed"));}
            });
        }else begin.run();
    }
    private boolean prepareStillAllowed(Show show,String id,QaFullscreenTrace qa){
        if(show.lease.canPrepare(SystemClock.elapsedRealtime()))return true;
        persistReceipt(id,show.unopenedReceiptOutcome);
        main.post(()->{if(current==show){qaExpire(show,SystemClock.elapsedRealtime(),false);finish(show,"unavailable");}else qaEmit(qa);});
        return false;
    }
    private void finish(Show show,String outcome){
        finish(show,outcome,null);
    }
    private void finish(Show show,String outcome,String evidence){
        if(current!=show){note(show.qa,FINISH_STALE);qaEmit(show.qa);return;}
        if(!show.lease.opened())show.unopenedReceiptOutcome="cancelled".equals(outcome)?"cancelled":"failed";
        show.lease.finish();current=null;
        if(show.qa!=null)note(show.qa,switch(outcome){case "unavailable"->FINISH_UNAVAILABLE;case "failed"->FINISH_FAILED;case "cancelled"->FINISH_CANCELLED;case "shown"->FINISH_SHOWN;default->FINISH_OTHER;});
        // A terminal no-reward receipt is revisable by an honest late earned callback.
        if(show.requestId!=null&&show.reserved)persistReceipt(show.requestId,"cancelled".equals(outcome)||"shown".equals(outcome)?"cancelled":"failed");
        JSObject closed=new JSObject();closed.put("presentationId",show.lease.id);closed.put("result",outcome);if(evidence!=null)closed.put("evidence",evidence);notifyListeners("fullscreenClosed",closed);
        JSObject reply=new JSObject();reply.put("result",outcome);if(evidence!=null)reply.put("evidence",evidence);show.call.resolve(reply);reconcileBanner();statusChanged();qaEmit(show.qa);
    }
    private void resolve(PluginCall call,String outcome){JSObject result=new JSObject();result.put("result",outcome);call.resolve(result);}
    @PluginMethod public void setBanner(PluginCall call){main.post(()->{
        try{bannerDesired=Boolean.TRUE.equals(call.getBoolean("visible",false));reconcileBanner();call.resolve();}
        catch(Exception error){call.reject("Banner intent failed");}
    });}
    private void reconcileBanner(){
        if(provider==null)return;
        try{
            if(!active()||current!=null)hideInline();
            String reason=bannerBlock();
            boolean visible=false;
            if(reason==null){
                if(banner==null){
                    boolean persistent=provider.supportsStore();
                    boolean trace=persistent&&getActivity().getIntent().getBooleanExtra("crossmath_banner_qa",false);
                    banner=new NativeBannerHost(bridge.getWebView(),persistent,trace,provider::bannerDrawIdentity,this::reconcileBanner);
                }
                visible=banner.width()>0&&banner.apply(provider.banner(banner.width()));
                if(!visible)reason="geometry-pending";
            }else if(banner!=null){
                banner.hide(reason);
                if(!provider.configured())banner.releaseReservation();
            }
            reportBannerReason(reason);
            provider.bannerVisible(visible);
        }catch(RuntimeException error){
            if(banner!=null)banner.hide("placement-error");
            reportBannerReason("placement-error");provider.bannerVisible(false);
        }
    }
    private String bannerBlock(){
        if(disposed)return "disposed";
        if(current!=null)return "fullscreen";
        if(!foreground)return "background";
        if(!active())return "window-focus";
        if(ime)return "keyboard";
        if(!provider.configured()||!provider.bannerReady())return "sdk-unavailable";
        if(inlineBounds!=null)return "inline-owner";
        return bannerDesired?null:"web-blocked";
    }
    private void reportBannerReason(String reason){
        bannerHealthReason=reason==null?"view_attached":reason;
        if(!isDemoProvider()||Objects.equals(reason,bannerReason))return;
        bannerReason=reason;
        android.util.Log.i("CrossmathAdsDemo",reason==null?"banner.placed":"banner.suppressed reason="+reason);
    }
    @PluginMethod public void setInlineBanner(PluginCall call){main.post(()->{
        if(!Boolean.TRUE.equals(call.getBoolean("visible",false))){
            inlineBounds=null;hideInline();reconcileBanner();call.resolve();return;
        }
        if(!active()||ime||current!=null||journal==null||!provider.configured()||!provider.supportsStore()){
            if(provider.supportsStore())rejectInline("host or demo SDK is unavailable");
            else hideInline();
            call.resolve();return;
        }
        View web=bridge.getWebView();
        long viewportW=BridgeNumbers.counter(call.getData().opt("viewportWidth"));
        long viewportH=BridgeNumbers.counter(call.getData().opt("viewportHeight"));
        long x=BridgeNumbers.counter(call.getData().opt("x")),y=BridgeNumbers.counter(call.getData().opt("y"));
        long w=BridgeNumbers.counter(call.getData().opt("width")),h=BridgeNumbers.counter(call.getData().opt("height"));
        if(viewportW<200||viewportW>2000||viewportH<240||viewportH>2600||x<0||y<0||w<100||h<100||w>viewportW-x||h>viewportH-y){
            rejectInline("invalid CSS slot");call.resolve();return;
        }
        double scaleX=web.getWidth()/(double)viewportW;
        double scaleY=web.getHeight()/(double)viewportH;
        // CSS viewport dimensions are rounded independently. Bound the difference by
        // one CSS px per axis so stale keyboard/banner geometry cannot place a view.
        double rounding=scaleX/viewportW+scaleY/viewportH;
        if(scaleX<=0||scaleY<=0||Math.abs(scaleX-scaleY)>rounding){
            rejectInline("viewport size changed");call.resolve();return;
        }
        Rect bounds=new Rect((int)Math.ceil(x*scaleX),(int)Math.ceil(y*scaleY),
            (int)Math.floor((x+w)*scaleX),(int)Math.floor((y+h)*scaleY));
        inlineBounds=bounds;
        inlineBaseWidth=web.getWidth();inlineBaseHeight=web.getHeight();
        reconcileBanner();
        try{showInline(web,bounds);}catch(RuntimeException failure){rejectInline("SDK view could not be attached");}
        call.resolve();
    });}
    private void rejectInline(String reason){
        if(!reason.equals(inlineRejection)){
            inlineRejection=reason;
            android.util.Log.i("CrossmathAdsDemo","store-inline.unavailable "+reason);
        }
        inlineBounds=null;hideInline();reconcileBanner();
    }
    private void showInline(View web,Rect bounds){
        if(web.getWidth()!=inlineBaseWidth||web.getHeight()!=inlineBaseHeight){rejectInline("viewport size changed");return;}
        View creative=provider.inlineBanner(bounds.width(),bounds.height());
        if(creative==null){rejectInline("slot too small or provider unavailable");return;}
        creative.measure(View.MeasureSpec.makeMeasureSpec(bounds.width(),View.MeasureSpec.AT_MOST),
            View.MeasureSpec.makeMeasureSpec(bounds.height(),View.MeasureSpec.AT_MOST));
        int width=creative.getMeasuredWidth(),height=creative.getMeasuredHeight();
        if(width<=0||height<=0||width>bounds.width()||height>bounds.height()){rejectInline("SDK view exceeds slot");return;}
        inlineRejection=null;
        ViewGroup content=getActivity().findViewById(android.R.id.content);
        int[] origin=new int[2],page=new int[2];content.getLocationInWindow(origin);web.getLocationInWindow(page);
        int left=page[0]-origin[0]-content.getPaddingLeft()+bounds.left+(bounds.width()-width)/2;
        int top=page[1]-origin[1]-content.getPaddingTop()+bounds.top+(bounds.height()-height)/2;
        FrameLayout.LayoutParams size=new FrameLayout.LayoutParams(width,height);
        size.leftMargin=left;size.topMargin=top;
        if(inlineView!=creative){hideInline();content.addView(creative,size);inlineView=creative;
            android.util.Log.i("CrossmathAdsDemo","store-inline.view_visible x="+left+" y="+top+" width="+width+" height="+height+" paint unverified");
        }else{
            FrameLayout.LayoutParams previous=(FrameLayout.LayoutParams)creative.getLayoutParams();
            if(previous.width!=width||previous.height!=height||previous.leftMargin!=left||previous.topMargin!=top)creative.setLayoutParams(size);
        }
    }
    private void hideInline(){
        if(inlineView!=null&&inlineView.getParent() instanceof ViewGroup)((ViewGroup)inlineView.getParent()).removeView(inlineView);
        inlineView=null;
    }
    @Override protected void handleOnPause(){
        rewardFocus.invalidate();foreground=false;reconcileBanner();
        if(current!=null&&!current.lease.opened()){note(current.qa,OWNER_PAUSE);finish(current,"cancelled");}
        statusChanged();
    }
    @Override protected void handleOnResume(){foreground=true;refreshProvider();reconcileBanner();statusChanged();}
    @Override protected void handleOnDestroy(){
        rewardFocus.invalidate();
        if(foregroundOwner==this)foregroundOwner=null;
        disposed=true;foreground=false;hideInline();
        if(current!=null){
            Show show=current;boolean unopened=!show.lease.opened();
            if(unopened)show.unopenedReceiptOutcome="cancelled";
            show.lease.finish();current=null;
            if(unopened&&show.requestId!=null&&show.reserved)persistReceipt(show.requestId,"cancelled");
            resolve(show.call,"cancelled");note(show.qa,OWNER_DESTROY);qaEmit(show.qa);
        }
        ViewTreeObserver observer=bridge.getWebView().getViewTreeObserver();
        if(observer.isAlive()){
            if(focus!=null)observer.removeOnWindowFocusChangeListener(focus);
            observer.removeOnPreDrawListener(imeObserver);
        }
        if(banner!=null)banner.dispose();provider.dispose();
    }
}
