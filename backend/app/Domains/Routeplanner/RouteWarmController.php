<?php

namespace App\Domains\Routeplanner;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * POST /api/roads/warm: preloads the road tiles of a large circle (up to 20 km) into the shared cache. One call works for a
 * limited time; the client repeats it until `missing` is 0: {"total", "missing", "fetched"}.
 */
final class RouteWarmController
{
    public function __invoke(RouteWarmRequest $request, RouteTiles $tiles): JsonResponse
    {
        /** @var array{lat: numeric-string|float|int, lon: numeric-string|float|int, radius: numeric-string|int} $input */
        $input = $request->validated();
        $radius = (int) $input['radius'];
        $maxRadius = config('routeplanner.warm_max_radius');
        $maxTiles = config('routeplanner.warm_max_tiles');
        $covering = $tiles->covering((float) $input['lat'], (float) $input['lon'], min($radius, is_int($maxRadius) ? $maxRadius : 20000));
        if (count($covering) > (is_int($maxTiles) ? $maxTiles : 600)) {
            return new JsonResponse(['error' => 'too_large', 'message' => 'Het gebied is te groot.'], 422);
        }

        try {
            return new JsonResponse($tiles->fill($covering));
        } catch (RuntimeException) {
            return new JsonResponse(['error' => 'overpass_unavailable', 'message' => 'Wegenkaart tijdelijk niet beschikbaar, probeer het zo opnieuw.'], 502);
        }
    }
}
