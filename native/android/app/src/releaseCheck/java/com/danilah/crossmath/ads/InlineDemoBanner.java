package com.danilah.crossmath.ads;

import android.app.Activity;
import android.os.Handler;
import android.os.SystemClock;
import android.view.View;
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
    private final AdLoadSlot<BannerAdView> load=new AdLoadSlot<>();
    private BannerAdView banner;
    private int width,height,generation;
    private boolean loaded;
    InlineDemoBanner(Activity activity,Handler main,Consumer<String> trace){
        this.activity=activity;
        this.main=main;
        this.trace=trace;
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
            banner=new BannerAdView(activity);
            banner.setAdSize(BannerAdSize.inline(activity,width,height));
            banner.setAutomaticRefreshingEnabled(false);
        }
        if(loaded)return banner;
        long token=load.begin(SystemClock.elapsedRealtime());
        if(token<0)return banner;
        final BannerAdView candidate=banner;
        final int owner=generation;
        candidate.setBannerAdEventListener(new BannerAdEventListener(){
            public void onAdLoaded(){main.post(()->{
                if(owner!=generation||!load.loaded(token,candidate))return;
                loaded=true;
                trace.accept("store-inline.loaded");
            });}
            public void onAdFailedToLoad(AdRequestError error){main.post(()->{
                if(owner==generation&&load.failed(token,SystemClock.elapsedRealtime()))trace.accept("store-inline.load_failed");
            });}
            public void onAdClicked(){}
            public void onImpression(ImpressionData data){main.post(()->{
                if(owner==generation&&loaded)trace.accept("store-inline.impression");
            });}
        });
        main.postDelayed(()->{
            if(owner!=generation||!load.expired(token,SystemClock.elapsedRealtime()))return;
            load.failed(token,SystemClock.elapsedRealtime());
            ++generation;
            destroy();
            trace.accept("store-inline.load_timeout");
        },AdLoadSlot.WATCHDOG_MS);
        try{
            candidate.loadAd(new AdRequest.Builder("demo-banner-yandex").build());
            trace.accept("store-inline.request");
        }catch(RuntimeException error){load.failed(token,SystemClock.elapsedRealtime());}
        return banner;
    }
    void clear(){
        ++generation;
        load.invalidate();
        loaded=false;
        destroy();
    }
    private void destroy(){
        if(banner==null)return;
        if(banner.getParent() instanceof android.view.ViewGroup)((android.view.ViewGroup)banner.getParent()).removeView(banner);
        banner.setBannerAdEventListener(null);
        banner.destroy();
        banner=null;
    }
}
