<?php

use App\Domains\Garmin\GarminController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'throttle:30,1,garmin'])->group(function (): void {
    Route::get('/garmin/status', [GarminController::class, 'status'])->name('garmin.status');
    Route::post('/garmin/key', [GarminController::class, 'save'])->name('garmin.key.save');
    Route::post('/garmin/key/remove', [GarminController::class, 'remove'])->name('garmin.key.remove');
});
