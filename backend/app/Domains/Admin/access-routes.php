<?php

use App\Domains\Admin\Access\AccessController;
use App\Domains\Admin\Access\AccessUnlocked;
use App\Domains\Admin\Access\AccessWriteController;
use Illuminate\Support\Facades\Route;

// Management of the admin API from the app (Settings > API access). Signed in with a session; the changes also need the
// admin password (unlocked for 30 minutes, confirmed again per change). Password attempts have their own shared limit.
Route::prefix('access')->middleware(['auth:sanctum', 'throttle:60,1,access'])->group(function (): void {
    Route::get('status', [AccessController::class, 'status'])->name('access.status');
    Route::post('password', [AccessWriteController::class, 'password'])->name('access.password');
    Route::post('unlock', [AccessWriteController::class, 'unlock'])->name('access.unlock');
    Route::post('lock', [AccessWriteController::class, 'lock'])->name('access.lock');

    Route::middleware(AccessUnlocked::class)->group(function (): void {
        Route::get('tokens', [AccessController::class, 'tokens'])->name('access.tokens');
        Route::post('tokens', [AccessWriteController::class, 'createToken'])->name('access.tokens.create');
        Route::post('tokens/{id}/rotate', [AccessWriteController::class, 'rotateToken'])->whereUuid('id')->name('access.tokens.rotate');
        Route::post('tokens/{id}/revoke', [AccessWriteController::class, 'revokeToken'])->whereUuid('id')->name('access.tokens.revoke');
        Route::get('audit', [AccessController::class, 'audit'])->name('access.audit');
        Route::get('overview', [AccessController::class, 'overview'])->name('access.overview');
    });
});
