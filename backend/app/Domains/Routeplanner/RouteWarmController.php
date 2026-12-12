<?php

namespace App\Domains\Routeplanner;

use Illuminate\Http\JsonResponse;

/**
 * Background preload of a large circle (up to 20 km) into the tile cache. POST starts it (the queue worker does the work, also
 * when the app is closed), GET shows the progress: {"state": running|done|failed|none, "total", "missing", "radius"}.
 */
final class RouteWarmController
{
    public function start(RouteWarmRequest $request, RouteTiles $tiles, WarmAreaStatus $status): JsonResponse
    {
        /** @var array{lat: numeric-string|float|int, lon: numeric-string|float|int, radius: numeric-string|int} $input */
        $input = $request->validated();
        $radius = (int) $input['radius'];
        $maxTiles = config('routeplanner.warm_max_tiles');
        $covering = $tiles->covering((float) $input['lat'], (float) $input['lon'], $radius);
        if (count($covering) > (is_int($maxTiles) ? $maxTiles : 600)) {
            return new JsonResponse(['error' => 'too_large', 'message' => 'Het gebied is te groot.'], 422);
        }
        if ($status->isRunning()) {
            return new JsonResponse(['error' => 'busy', 'message' => 'Er loopt al een gebied te laden.'] + $this->payload($status), 409);
        }

        $status->put('running', count($covering), count($covering), $radius);
        WarmAreaJob::dispatch((float) $input['lat'], (float) $input['lon'], $radius);

        return new JsonResponse($this->payload($status), 202);
    }

    public function show(WarmAreaStatus $status): JsonResponse
    {
        return new JsonResponse($this->payload($status));
    }

    /**
     * @return array{state: string, total: int, missing: int, radius: int, error: string|null}
     */
    private function payload(WarmAreaStatus $status): array
    {
        $now = $status->get();

        return $now === null
            ? ['state' => 'none', 'total' => 0, 'missing' => 0, 'radius' => 0, 'error' => null]
            : ['state' => $now['state'], 'total' => $now['total'], 'missing' => $now['missing'], 'radius' => $now['radius'], 'error' => $now['error'] ?? null];
    }
}
