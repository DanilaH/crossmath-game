package com.danilah.crossmath;

import java.util.function.Consumer;

/** The store SDK is present only in a separately configured Android store test build. */
interface ReviewSdk {
 void prepare(Consumer<Object> ready,Consumer<Throwable> failure);
 void launch(Object prepared,Runnable finished,Consumer<Throwable> failure);
}
