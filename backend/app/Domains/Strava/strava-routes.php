<?php

use App\Domains\Strava\ActivityDetailController;
use App\Domains\Strava\CallbackController;
use App\Domains\Strava\ConnectController;
use App\Domains\Strava\DisableWebhookController;
use App\Domains\Strava\DisconnectController;
use App\Domains\Strava\EnableWebhookController;
use App\Domains\Strava\RemoveConfigController;
use App\Domains\Strava\SaveConfigController;
use App\Domains\Strava\StatusController;
use App\Domains\Strava\SyncController;
use App\Domains\Strava\WebhookEventController;
use App\Domains\Strava\WebhookVerifyController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'throttle:60,1,strava'])->group(function (): void {
    Route::get('/strava/status', StatusController::class)->name('strava.status');
    Route::post('/strava/config', SaveConfigController::class)->name('strava.config.save');
    Route::post('/strava/config/remove', RemoveConfigController::class)->name('strava.config.remove');
    Route::get('/strava/connect', ConnectController::class)->name('strava.connect');
    Route::get('/strava/callback', CallbackController::class)->name('strava.callback');
    Route::post('/strava/disconnect', DisconnectController::class)->name('strava.disconnect');
    Route::post('/strava/webhook/enable', EnableWebhookController::class)->name('strava.webhook.enable');
    Route::post('/strava/webhook/disable', DisableWebhookController::class)->name('strava.webhook.disable');
    Route::get('/activities/{id}/detail', ActivityDetailController::class)->where('id', '[A-Za-z0-9_-]{6,64}')->name('strava.activity.detail');
});

// A Strava sync can take a while and uses the Strava read limit: a tighter limit of its own.
Route::middleware(['auth:sanctum', 'throttle:6,1,strava-sync'])->post('/strava/sync', SyncController::class)->name('strava.sync');

// Public on purpose: Strava has no cookie. Only on the secret callback URL, see StravaWebhook.
Route::middleware('throttle:60,1,strava-webhook')->group(function (): void {
    Route::get('/strava/webhook/{token}', WebhookVerifyController::class)->where('token', '[A-Za-z0-9_-]{32}')->name('strava.webhook.verify');
    Route::post('/strava/webhook/{token}', WebhookEventController::class)->where('token', '[A-Za-z0-9_-]{32}')->name('strava.webhook.event');
});
