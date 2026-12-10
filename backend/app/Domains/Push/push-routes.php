<?php

use App\Domains\Push\ConfigController;
use App\Domains\Push\PrefsController;
use App\Domains\Push\SubscribeController;
use App\Domains\Push\TestController;
use App\Domains\Push\UnsubscribeController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'throttle:60,1,push'])->group(function (): void {
    Route::get('/push/config', ConfigController::class)->name('push.config');
    Route::post('/push/subscribe', SubscribeController::class)->name('push.subscribe');
    Route::post('/push/unsubscribe', UnsubscribeController::class)->name('push.unsubscribe');
    Route::post('/push/prefs', PrefsController::class)->name('push.prefs');
});

// A test message goes to every device through the push service: a tighter limit of its own.
Route::middleware(['auth:sanctum', 'throttle:6,1,push-test'])->post('/push/test', TestController::class)->name('push.test');
