<?php

namespace App\Domains\Routeplanner;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * GET /api/roads: the walkable roads around a point, from the shared tile cache: {"ways": [{id, tags, geometry}], "cachedAt": epoch ms of the
 * oldest tile used}.
 */
final class RouteWaysController
{
    public function __invoke(RouteWaysRequest $request, RouteTiles $tiles): JsonResponse
    {
        /** @var array{lat: numeric-string|float|int, lon: numeric-string|float|int, radius: numeric-string|int} $input */
        $input = $request->validated();
        $lat = (float) $input['lat'];
        $lon = (float) $input['lon'];
        $radius = (int) $input['radius'];

        $covering = $tiles->covering($lat, $lon, $radius);
        $max = config('routeplanner.max_tiles');
        if (count($covering) > (is_int($max) ? $max : 64)) {
            return new JsonResponse(['error' => 'too_large', 'message' => 'Het gebied is te groot.'], 422);
        }

        try {
            $result = $tiles->ways($covering);
        } catch (RuntimeException) {
            // Not 502: a proxy in front of the app replaces the body of that, and with it the message.
            return new JsonResponse(['error' => 'overpass_unavailable', 'message' => 'Wegenkaart tijdelijk niet beschikbaar, probeer het zo opnieuw.'], 424);
        }

        if ($result['missing'] > 0) {
            // Progress was made but not every tile is cached yet: the client asks again (cached tiles are instant).
            return (new JsonResponse(['pending' => $result['missing'], 'ways' => [], 'cachedAt' => null], 202))->header('Cache-Control', 'no-store');
        }

        return (new JsonResponse(['ways' => $result['ways'], 'cachedAt' => $result['cachedAt']]))->header('Cache-Control', 'private, max-age=600');
    }
}
