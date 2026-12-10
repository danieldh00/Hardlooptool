<?php

use App\Domains\Sync\SyncController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'throttle:120,1,sync-read'])->group(function (): void {
    Route::get('/sync', [SyncController::class, 'snapshot'])->name('sync.snapshot');
});

Route::middleware(['auth:sanctum', 'throttle:60,1,sync-write'])->group(function (): void {
    Route::post('/sync', [SyncController::class, 'push'])->name('sync.push');
});
