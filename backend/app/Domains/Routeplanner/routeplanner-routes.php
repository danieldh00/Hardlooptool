<?php

use App\Domains\Routeplanner\RouteWaysController;
use Illuminate\Support\Facades\Route;

// Overpass is slow and rate limited, so the limit is tight; a tile that is cached costs nothing.
Route::middleware(['auth:sanctum', 'throttle:20,1,route-ways'])->group(function (): void {
    Route::get('/route/ways', RouteWaysController::class)->name('route.ways');
});
