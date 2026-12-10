<?php

use App\Domains\Admin\AdminAuthenticate;
use App\Domains\Admin\AdminDestroyController;
use App\Domains\Admin\AdminFallbackController;
use App\Domains\Admin\AdminIndexController;
use App\Domains\Admin\AdminMetaController;
use App\Domains\Admin\AdminOpenApiController;
use App\Domains\Admin\AdminShowController;
use App\Domains\Admin\AdminStoreController;
use App\Domains\Admin\AdminSummaryController;
use App\Domains\Admin\AdminUpdateController;
use Illuminate\Support\Facades\Route;

// Server-to-server API for a dashboard: Bearer token only, own rate limits (AdminAuthenticate). Contract 1.8.0.
Route::prefix('admin/v1')->middleware(AdminAuthenticate::class)->group(function (): void {
    Route::get('meta', AdminMetaController::class)->name('admin.meta');
    Route::get('openapi.json', AdminOpenApiController::class)->name('admin.openapi');
    Route::get('summary', AdminSummaryController::class)->name('admin.summary');
    Route::get('{collection}', AdminIndexController::class)->name('admin.index');
    Route::post('{collection}', AdminStoreController::class)->name('admin.store');
    Route::get('{collection}/{id}', AdminShowController::class)->name('admin.show');
    Route::put('{collection}/{id}', AdminUpdateController::class)->name('admin.update');
    Route::delete('{collection}/{id}', AdminDestroyController::class)->name('admin.destroy');
    Route::any('{path}', AdminFallbackController::class)->where('path', '.*');
});
