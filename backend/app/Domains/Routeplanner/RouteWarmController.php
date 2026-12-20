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

        $status->rememberCenter((float) $input['lat'], (float) $input['lon']);
        // Tiles that are cached already count as done: a second run over the same area does not start at 0 again.
        $missing = $tiles->countMissing($covering);
        if ($missing === 0) {
            $status->put('done', count($covering), 0, $radius);

            return new JsonResponse($this->payload($status), 202);
        }
        $status->put('running', count($covering), $missing, $radius);
        WarmAreaJob::dispatch((float) $input['lat'], (float) $input['lon'], $radius);

        return new JsonResponse($this->payload($status), 202);
    }

    /**
     * One round in this request: the page calls it when the queue worker does not pick up the job, so loading still progresses while
     * the page is open. Same status and same result as the background job.
     */
    public function step(RouteWarmRequest $request, RouteTiles $tiles, WarmAreaStatus $status, WarmAreaRunner $runner): JsonResponse
    {
        /** @var array{lat: numeric-string|float|int, lon: numeric-string|float|int, radius: numeric-string|int} $input */
        $input = $request->validated();
        $radius = (int) $input['radius'];
        $maxTiles = config('routeplanner.warm_max_tiles');
        if (count($tiles->covering((float) $input['lat'], (float) $input['lon'], $radius)) > (is_int($maxTiles) ? $maxTiles : 600)) {
            return new JsonResponse(['error' => 'too_large', 'message' => 'Het gebied is te groot.'], 422);
        }

        $status->rememberCenter((float) $input['lat'], (float) $input['lon']);
        $runner->round((float) $input['lat'], (float) $input['lon'], $radius, $status->get()['stalled'] ?? 0);

        return new JsonResponse($this->payload($status));
    }

    public function show(WarmAreaStatus $status): JsonResponse
    {
        return new JsonResponse($this->payload($status));
    }

    /**
     * @return array{state: string, total: int, missing: int, radius: int, error: string|null, age: int, lat: float|null, lon: float|null}
     */
    private function payload(WarmAreaStatus $status): array
    {
        $now = $status->get();

        return $now === null
            ? ['state' => 'none', 'total' => 0, 'missing' => 0, 'radius' => 0, 'error' => null, 'age' => 0, 'lat' => null, 'lon' => null]
            : ['state' => $now['state'], 'total' => $now['total'], 'missing' => $now['missing'], 'radius' => $now['radius'], 'error' => $now['error'] ?? null, 'age' => max(0, now()->getTimestamp() - $now['updatedAt']), 'lat' => $status->center()['lat'] ?? null, 'lon' => $status->center()['lon'] ?? null];
    }
}
