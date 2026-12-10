<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;

/*
 * The backend is a pure JSON API for the Vue SPA in ../frontend (ADR 0002).
 * There are no web routes: the SPA is served by the web container, which proxies /api and /sanctum here.
 */
return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
        // Routes outside /api (rare): each domain's routes/root.php, without a middleware group.
        then: function (): void {
            $rootRoutes = glob(__DIR__.'/../app/Domains/*/routes/root.php') ?: [];
            sort($rootRoutes);
            foreach ($rootRoutes as $rootRoute) {
                require $rootRoute;
            }
        },
    )
    // Every domain's Console folder, so a new domain with commands needs no edit here.
    ->withCommands(glob(__DIR__.'/../app/Domains/*/Console', GLOB_ONLYDIR) ?: [])
    ->withMiddleware(function (Middleware $middleware): void {
        // Sanctum SPA authentication: session cookies for requests from the stateful (same-origin) frontend.
        $middleware->statefulApi();
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(fn (Request $request) => true);
    })->create();
