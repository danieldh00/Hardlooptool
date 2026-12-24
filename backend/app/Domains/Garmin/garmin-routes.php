<?php

use App\Domains\Garmin\GarminController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'throttle:30,1,garmin'])->group(function (): void {
    Route::get('/garmin/status', [GarminController::class, 'status'])->name('garmin.status');
    Route::post('/garmin/key', [GarminController::class, 'save'])->name('garmin.key.save');
    Route::get('/garmin/days', [GarminController::class, 'days'])->name('garmin.days');
    Route::post('/garmin/key/remove', [GarminController::class, 'remove'])->name('garmin.key.remove');
});

// A sync calls Garmin several times per chunk of days: a tighter limit of its own.
Route::middleware(['auth:sanctum', 'throttle:6,1,garmin-sync'])->post('/garmin/sync', [GarminController::class, 'sync'])->name('garmin.sync');
