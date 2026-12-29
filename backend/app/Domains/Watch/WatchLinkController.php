<?php

namespace App\Domains\Watch;

use Illuminate\Http\JsonResponse;

/** The Garmin watch as the web app sees it: link it with its code, send it a route, or unlink it. */
final class WatchLinkController
{
    public function __construct(private readonly PairedWatch $watch, private readonly SentRoutes $routes) {}

    public function status(): JsonResponse
    {
        return $this->respond();
    }

    public function claim(ClaimWatchRequest $request): JsonResponse
    {
        if (! $this->watch->claim($request->string('code')->toString())) {
            return new JsonResponse(['error' => 'unknown_code', 'message' => 'Deze code klopt niet of is verlopen. Kijk op je horloge voor een nieuwe.'], 422);
        }

        return $this->respond();
    }

    public function send(SendRouteRequest $request): JsonResponse
    {
        if ($this->watch->since() === null) {
            return new JsonResponse(['error' => 'no_watch', 'message' => 'Koppel eerst je horloge bij Instellingen, Garmin.'], 409);
        }
        $this->routes->add($request->string('name')->toString(), $request->points());

        return $this->respond();
    }

    public function remove(): JsonResponse
    {
        $this->watch->forget();
        $this->routes->forget();

        return $this->respond();
    }

    private function respond(): JsonResponse
    {
        return (new JsonResponse(['pairedAt' => $this->watch->since()]))->header('Cache-Control', 'no-store');
    }
}
