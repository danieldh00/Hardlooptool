<?php

use App\Domains\Routeplanner\RouteWarmController;
use App\Domains\Routeplanner\RouteWaysController;
use Illuminate\Support\Facades\Route;

// Overpass is slow and rate limited, so the limit is tight; a tile that is cached costs nothing.
Route::middleware(['auth:sanctum', 'throttle:20,1,route-ways'])->group(function (): void {
    Route::get('/roads', RouteWaysController::class)->name('route.ways');
});

// Preload of a large area in the background: start (one run at a time) and progress.
Route::middleware(['auth:sanctum', 'throttle:30,1,route-warm'])->group(function (): void {
    Route::post('/roads/warm', [RouteWarmController::class, 'start'])->name('route.warm');
    Route::post('/roads/warm/step', [RouteWarmController::class, 'step'])->name('route.warm.step');
    Route::get('/roads/warm', [RouteWarmController::class, 'show'])->name('route.warm.status');
});
