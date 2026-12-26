<?php

use App\Domains\Activities\ImportController;
use App\Domains\Activities\TracksController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'throttle:10,1,activities-import'])->post('/activities/import', ImportController::class)->name('activities.import');
// A new device asks for the whole history in pages, so the limit is wider than elsewhere.
Route::middleware(['auth:sanctum', 'throttle:120,1,tracks'])->get('/tracks', TracksController::class)->name('tracks');
