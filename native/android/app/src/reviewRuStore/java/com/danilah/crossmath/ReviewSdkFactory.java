package com.danilah.crossmath;

import android.content.Context;
import android.os.Build;
import java.util.function.Consumer;
import ru.rustore.sdk.review.RuStoreReviewManager;
import ru.rustore.sdk.review.RuStoreReviewManagerFactory;
import ru.rustore.sdk.review.model.ReviewInfo;

final class ReviewSdkFactory {
 private ReviewSdkFactory(){}

 static ReviewSdk create(Context context){
  if(Build.VERSION.SDK_INT<26)return null;
  RuStoreReviewManager manager=RuStoreReviewManagerFactory.INSTANCE.create(context);
  return new ReviewSdk(){
   public void prepare(Consumer<Object> ready,Consumer<Throwable> failure){
    manager.requestReviewFlow().addOnSuccessListener(ready::accept).addOnFailureListener(failure::accept);
   }
   public void launch(Object prepared,Runnable finished,Consumer<Throwable> failure){
    manager.launchReviewFlow((ReviewInfo)prepared).addOnSuccessListener(ignored->finished.run()).addOnFailureListener(failure::accept);
   }
  };
 }
}
