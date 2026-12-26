<?php

use App\Domains\Segments\SegmentsController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'throttle:60,1,segments'])->group(function (): void {
    Route::get('/segments', [SegmentsController::class, 'index'])->name('segments');
    Route::post('/segments', [SegmentsController::class, 'store'])->name('segments.store');
    Route::delete('/segments/{id}', [SegmentsController::class, 'remove'])->whereUuid('id')->name('segments.remove');
});
