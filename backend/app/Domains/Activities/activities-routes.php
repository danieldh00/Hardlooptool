<?php

use App\Domains\Activities\HiddenController;
use App\Domains\Activities\ImportController;
use App\Domains\Activities\TracksController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'throttle:10,1,activities-import'])->post('/activities/import', ImportController::class)->name('activities.import');
// A new device asks for the whole history in pages, so the limit is wider than elsewhere.
Route::middleware(['auth:sanctum', 'throttle:120,1,tracks'])->get('/tracks', TracksController::class)->name('tracks');

Route::middleware(['auth:sanctum', 'throttle:60,1,activities-hidden'])->group(function (): void {
    Route::get('/activities/hidden', [HiddenController::class, 'index'])->name('activities.hidden');
    Route::post('/activities/{id}/hide', [HiddenController::class, 'hide'])->where('id', '[\w-]{1,64}')->name('activities.hide');
    Route::post('/activities/{id}/restore', [HiddenController::class, 'restore'])->where('id', '[\w-]{1,64}')->name('activities.restore');
});
