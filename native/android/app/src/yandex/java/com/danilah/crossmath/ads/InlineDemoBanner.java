package com.danilah.crossmath.ads;

import android.app.Activity;
import com.danilah.crossmath.BuildConfig;
import android.os.Handler;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import com.yandex.mobile.ads.banner.BannerAdEventListener;
import com.yandex.mobile.ads.banner.BannerAdSize;
import com.yandex.mobile.ads.banner.BannerAdView;
import com.yandex.mobile.ads.common.AdRequest;
import com.yandex.mobile.ads.common.AdRequestError;
import com.yandex.mobile.ads.common.ImpressionData;
import java.util.function.Consumer;

/** Store placement owns a separate SDK view, dimensions, backoff and callback generation. */
final class InlineDemoBanner {
    private final Activity activity;
    private final Handler main;
    private final Consumer<String> trace;
    private final AdHealth health;
    private final AdLoadSlot<BannerAdView> load=new AdLoadSlot<>();
    private FrameLayout frame;
    private BannerAdView banner;
    private int width,height,generation;
    private boolean loaded;
    InlineDemoBanner(Activity activity,Handler main,Consumer<String> trace,AdHealth health){
        this.activity=activity;
        this.main=main;
        this.trace=trace;
        this.health=health;
    }
    View view(int widthPx,int maxHeightPx){
        float density=activity.getResources().getDisplayMetrics().density;
        int widthDp=(int)Math.floor(widthPx/density);
        int maxHeightDp=Math.min(250,(int)Math.floor(maxHeightPx/density));
        if(widthDp<200||maxHeightDp<100)return null;
        if(width!=widthDp||height!=maxHeightDp){
            clear();
            width=widthDp;
            height=maxHeightDp;
        }
        if(banner==null){
            BannerAdSize size=BannerAdSize.inline(activity,width,height);
            banner=new BannerAdView(activity);
            banner.setAdSize(size);
            banner.setAutomaticRefreshingEnabled(false);
            frame=new FrameLayout(activity);
            frame.addView(banner,new FrameLayout.LayoutParams(size.getWidthInPixels(activity),
                ViewGroup.LayoutParams.WRAP_CONTENT,Gravity.TOP|Gravity.CENTER_HORIZONTAL));
            frame.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener(){
                public void onViewAttachedToWindow(View attached){attached.post(()->{
                    if(attached==frame&&attached.isAttachedToWindow())request();
                });}
                public void onViewDetachedFromWindow(View detached){}
            });
        }
        if(frame.getMinimumWidth()!=widthPx)frame.setMinimumWidth(widthPx);
        if(frame.getMinimumHeight()!=maxHeightPx)frame.setMinimumHeight(maxHeightPx);
        if(frame.isAttachedToWindow())request();
        return frame;
    }
    private void request(){
        if(loaded)return;
        long token=load.begin(SystemClock.elapsedRealtime());
        if(token<0)return;
        final BannerAdView candidate=banner;
        final int owner=generation;
        candidate.setBannerAdEventListener(new BannerAdEventListener(){
            public void onAdLoaded(){main.post(()->{
                if(owner!=generation||!load.loaded(token,candidate))return;
                loaded=true;
                health.result(AdDiagnostic.Format.banner,AdHealth.Result.loaded);
                trace.accept("store-inline.loaded");
            });}
            public void onAdFailedToLoad(AdRequestError error){main.post(()->{
                if(owner==generation&&load.failed(token,SystemClock.elapsedRealtime())){health.result(AdDiagnostic.Format.banner,AdHealth.Result.failed);trace.accept("store-inline.load_failed code="+error.getCode());}
            });}
            public void onAdClicked(){}
            public void onImpression(ImpressionData data){main.post(()->{
                if(owner==generation&&loaded)trace.accept("store-inline.impression");
            });}
        });
        main.postDelayed(()->{
            if(owner!=generation||!load.expired(token,SystemClock.elapsedRealtime()))return;
            if(load.failed(token,SystemClock.elapsedRealtime()))health.result(AdDiagnostic.Format.banner,AdHealth.Result.timeout);
            ++generation;
            destroy();
            trace.accept("store-inline.load_timeout");
        },AdLoadSlot.WATCHDOG_MS);
        health.attempted(AdDiagnostic.Format.banner);
        try{
            candidate.loadAd(new AdRequest.Builder(BuildConfig.YANDEX_BANNER_ID).build());
            trace.accept("store-inline.request");
        }catch(RuntimeException error){
            if(load.failed(token,SystemClock.elapsedRealtime()))health.result(AdDiagnostic.Format.banner,AdHealth.Result.exception);
            trace.accept("store-inline.load_exception");
        }
    }
    void clear(){
        ++generation;
        load.invalidate();
        loaded=false;
        destroy();
    }
    private void destroy(){
        if(banner==null)return;
        if(frame.getParent() instanceof ViewGroup)((ViewGroup)frame.getParent()).removeView(frame);
        frame.removeView(banner);
        banner.setBannerAdEventListener(null);
        banner.destroy();
        banner=null;
        frame=null;
    }
}
