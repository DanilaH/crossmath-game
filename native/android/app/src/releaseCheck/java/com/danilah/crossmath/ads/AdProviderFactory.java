package com.danilah.crossmath.ads;
import android.content.Context;import android.os.Handler;import java.util.concurrent.Executor;
public final class AdProviderFactory {
 public static CrossmathAdProvider create(Context context,Executor io,Handler main){return new YandexDemoProvider(context,io,main);}
 private AdProviderFactory(){}
}
