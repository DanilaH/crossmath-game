package com.danilah.crossmath.ads;

import android.view.*;
import android.graphics.Rect;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.WebView;
import android.widget.FrameLayout;
import java.util.function.Supplier;

/** Native sibling, never an overlay: the content root has already consumed safe insets. */
public final class NativeBannerHost {
    private final FrameLayout host,slot;
    private final WebView web;
    private View creative;
    private int reserved;
    private final boolean persistent, trace;
    private final Supplier<String> identity;
    private final View.OnLayoutChangeListener layout;
    private final ViewTreeObserver.OnDrawListener draw = this::sampleDraw;
    private String reason = "unplaced";
    private long draws;
    private boolean disposed;
    private boolean sampleScheduled;
    public NativeBannerHost(WebView web, boolean persistent, boolean trace, Supplier<String> identity, Runnable reconcile){
        this.web=web;ViewGroup parent=(ViewGroup)web.getParent();int index=parent.indexOfChild(web);
        this.persistent=persistent;this.trace=trace;this.identity=identity;
        ViewGroup.LayoutParams original=web.getLayoutParams();parent.removeView(web);
        host=new FrameLayout(web.getContext());parent.addView(host,index,original);
        host.addView(web,new FrameLayout.LayoutParams(-1,-1));
        slot=new FrameLayout(web.getContext());slot.setVisibility(View.INVISIBLE);
        slot.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        host.addView(slot,new FrameLayout.LayoutParams(-1,0,Gravity.BOTTOM));
        layout=(v,l,t,r,b,ol,ot,or,ob)->{if(r-l!=or-ol||b-t!=ob-ot)host.post(reconcile);};
        host.addOnLayoutChangeListener(layout);
        if(trace)host.getViewTreeObserver().addOnDrawListener(draw);
    }
    public int width(){return host.getWidth();}
    public boolean apply(View view){
        if(view==null||width()<=0){hide("geometry-unavailable");return false;}
        if(view!=creative){
            hide("replacement");if(view.getParent()!=null)throw new IllegalArgumentException("Banner already owned");slot.removeAllViews();
            creative=view;slot.addView(view,new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM));
        }
        view.measure(View.MeasureSpec.makeMeasureSpec(width(),View.MeasureSpec.EXACTLY),View.MeasureSpec.makeMeasureSpec(0,View.MeasureSpec.UNSPECIFIED));
        int height=view.getMeasuredHeight();
        if(height<=0||height>=host.getHeight()){hide("invalid-sdk-height");return false;}
        // Height comes from the current SDK view at this width, not a guessed CSS/dp constant.
        FrameLayout.LayoutParams banner=(FrameLayout.LayoutParams)slot.getLayoutParams();
        if(banner.height!=height){banner.height=height;slot.setLayoutParams(banner);}
        FrameLayout.LayoutParams page=(FrameLayout.LayoutParams)web.getLayoutParams();
        if(reserved!=height){page.bottomMargin=height;web.setLayoutParams(page);reserved=height;}
        slot.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        slot.setVisibility(View.VISIBLE);reason="placed";
        return true;
    }
    public void hide(String cause){
        reason=cause;
        slot.setVisibility(View.INVISIBLE);
        slot.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        if(!persistent)releaseReservation();
    }
    public void releaseReservation(){
        if(reserved==0)return;
        FrameLayout.LayoutParams page=(FrameLayout.LayoutParams)web.getLayoutParams();
        page.bottomMargin=0;web.setLayoutParams(page);reserved=0;
    }
    private void sampleDraw(){
        if(++draws>12000)return;
        int[] slotAt=new int[2], pageAt=new int[2], rootAt=new int[2];
        slot.getLocationOnScreen(slotAt);web.getLocationOnScreen(pageAt);
        View root=host.getRootView().findViewById(android.R.id.content);
        root.getLocationOnScreen(rootAt);
        Rect clip=new Rect();
        boolean visible=creative!=null&&slot.isShown()&&creative.isShown()&&creative.getGlobalVisibleRect(clip)
            &&clip.width()==creative.getWidth()&&clip.height()==creative.getHeight();
        Log.i("CrossmathBannerQA","draw ms="+SystemClock.elapsedRealtime()+" n="+draws+" visible="+visible
            +" view="+(creative==null?0:System.identityHashCode(creative))+" reason="+reason
            +" rect="+slotAt[0]+","+slotAt[1]+","+slot.getWidth()+","+slot.getHeight()
            +" creative="+clip.left+","+clip.top+","+clip.width()+","+clip.height()
            +" web="+pageAt[0]+","+pageAt[1]+","+web.getWidth()+","+web.getHeight()
            +" root="+rootAt[0]+","+rootAt[1]+","+root.getWidth()+","+root.getHeight()
            +" insets="+root.getPaddingLeft()+","+root.getPaddingTop()+","+root.getPaddingRight()+","+root.getPaddingBottom()
            +identity.get());
        if(!sampleScheduled){
            sampleScheduled=true;
            host.postDelayed(()->{sampleScheduled=false;if(!disposed&&host.isShown())host.invalidate();},90);
        }
    }
    public void dispose(){
        disposed=true;
        hide("disposed");releaseReservation();host.removeOnLayoutChangeListener(layout);
        if(trace&&host.getViewTreeObserver().isAlive()){
            host.getViewTreeObserver().removeOnDrawListener(draw);
        }
        slot.removeAllViews();creative=null;
    }
}
