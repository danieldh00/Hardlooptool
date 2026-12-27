<?php

use App\Domains\People\FeedController;
use App\Domains\People\ReceiveSamplesController;
use App\Domains\People\WorkoutsController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'throttle:60,1,people'])->prefix('people')->group(function (): void {
    Route::get('/workouts', [WorkoutsController::class, 'index'])->name('people.workouts');
    Route::get('/workouts/{id}', [WorkoutsController::class, 'show'])->whereUuid('id')->name('people.workouts.show');
    Route::delete('/workouts/{id}', [WorkoutsController::class, 'hide'])->whereUuid('id')->name('people.workouts.hide');
    Route::get('/feed', [FeedController::class, 'status'])->name('people.feed');
    Route::post('/feed', [FeedController::class, 'create'])->name('people.feed.create');
    Route::put('/feed/shared', [FeedController::class, 'share'])->name('people.feed.share');
    Route::put('/feed/receiver', [FeedController::class, 'receiver'])->name('people.feed.receiver');
    Route::put('/feed/person', [FeedController::class, 'person'])->name('people.feed.person');
    Route::delete('/feed', [FeedController::class, 'remove'])->name('people.feed.remove');
});

// Public on purpose: the Shortcuts app has no cookie. The token in the body decides whose samples these are.
Route::middleware('throttle:30,1,people-receive')->post('/people/receive', ReceiveSamplesController::class)->name('people.receive');
