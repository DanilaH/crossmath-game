package com.danilah.crossmath;

import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.view.View;

import java.util.Arrays;

/** The activity draws each edge in the WebView's coordinate space, under the SDK sibling. */
final class EdgeSurfaceDrawable extends Drawable {
  static final int TOP=0, BOTTOM=1, LEFT=2, RIGHT=3;
  private final View owner, web;
  private final Paint paint=new Paint();
  private final int[] ownerPosition=new int[2], webPosition=new int[2];
  private final Rect viewport=new Rect();
  private final Shader[] shaders=new Shader[4];
  private int[][] edges;
  private boolean updateShaders=true;

  EdgeSurfaceDrawable(View owner, View web, int[][] initial) {
    this.owner=owner;
    this.web=web;
    edges=initial;
  }

  void setEdges(int[][] next) {
    if(Arrays.deepEquals(edges,next))return;
    edges=next;
    updateShaders=true;
    invalidateSelf();
  }

  static boolean darkIcons(int[] edge) {
    // Compare white and black against the representative region behind centered chrome.
    double light=0;
    int start=edge.length/4, end=edge.length-start;
    for(int i=start;i<end;i++){
      int color=edge[i];
      light+=.2126*linear((color>>16)&255)+.7152*linear((color>>8)&255)+.0722*linear(color&255);
    }
    return light/(end-start)>.179;
  }

  private static double linear(int channel) {
    double value=channel/255.0;
    return value<=.04045?value/12.92:Math.pow((value+.055)/1.055,2.4);
  }

  @Override public void draw(Canvas canvas) {
    Rect outer=getBounds();
    if(web==null||web.getWidth()<2||web.getHeight()<2){
      paint.setShader(null);
      paint.setColor(edges[TOP][0]);
      canvas.drawRect(outer,paint);
      return;
    }
    owner.getLocationInWindow(ownerPosition);
    web.getLocationInWindow(webPosition);
    int left=webPosition[0]-ownerPosition[0],top=webPosition[1]-ownerPosition[1];
    int right=left+web.getWidth(),bottom=top+web.getHeight();
    if(updateShaders||viewport.left!=left||viewport.top!=top||viewport.right!=right||viewport.bottom!=bottom){
      viewport.set(left,top,right,bottom);
      shaders[TOP]=new LinearGradient(left+.5f,0,right-.5f,0,edges[TOP],null,Shader.TileMode.CLAMP);
      shaders[BOTTOM]=new LinearGradient(left+.5f,0,right-.5f,0,edges[BOTTOM],null,Shader.TileMode.CLAMP);
      shaders[LEFT]=new LinearGradient(0,top+.5f,0,bottom-.5f,edges[LEFT],null,Shader.TileMode.CLAMP);
      shaders[RIGHT]=new LinearGradient(0,top+.5f,0,bottom-.5f,edges[RIGHT],null,Shader.TileMode.CLAMP);
      updateShaders=false;
    }
    fill(canvas,TOP,outer.left,outer.top,outer.right,top);
    fill(canvas,BOTTOM,outer.left,bottom,outer.right,outer.bottom);
    fill(canvas,LEFT,outer.left,top,left,bottom);
    fill(canvas,RIGHT,right,top,outer.right,bottom);
  }

  private void fill(Canvas canvas,int edge,int left,int top,int right,int bottom){
    if(left>=right||top>=bottom)return;
    paint.setShader(shaders[edge]);
    canvas.drawRect(left,top,right,bottom,paint);
  }

  @Override public void setAlpha(int alpha){paint.setAlpha(alpha);invalidateSelf();}
  @Override public void setColorFilter(ColorFilter filter){paint.setColorFilter(filter);invalidateSelf();}
  @Override public int getOpacity(){return PixelFormat.TRANSLUCENT;}
}
