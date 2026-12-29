<?php

use App\Domains\Watch\WatchAppController;
use App\Domains\Watch\WatchLinkController;
use App\Domains\Watch\WatchWorkoutController;
use Illuminate\Support\Facades\Route;

// Same path as the previous app (/api/watch/<id>.workout): the "Naar Watch" link is a plain download.
Route::middleware(['auth:sanctum', 'throttle:60,1,watch'])
    ->get('/watch/{id}.workout', WatchWorkoutController::class)
    ->where('id', '[A-Za-z0-9_-]{1,100}')
    ->name('watch.workout');

Route::middleware(['auth:sanctum', 'throttle:30,1,watch-link'])->prefix('watch-app')->group(function (): void {
    Route::get('/status', [WatchLinkController::class, 'status'])->name('watch-app.status');
    Route::post('/claim', [WatchLinkController::class, 'claim'])->name('watch-app.claim');
    Route::post('/routes', [WatchLinkController::class, 'send'])->name('watch-app.routes');
    Route::delete('/', [WatchLinkController::class, 'remove'])->name('watch-app.remove');
});

// Public on purpose: a watch cannot sign in. Pairing gives nothing until somebody who is signed in types the code.
Route::middleware('throttle:10,1,watch-pair')->post('/watch-app/pair', [WatchAppController::class, 'pair'])->name('watch-app.pair');
Route::middleware('throttle:60,1,watch-app')->prefix('watch-app')->group(function (): void {
    Route::get('/items', [WatchAppController::class, 'items'])->name('watch-app.items');
    Route::get('/items/{id}.fit', [WatchAppController::class, 'file'])->where('id', '[A-Za-z0-9_-]{1,100}')->name('watch-app.file');
});
