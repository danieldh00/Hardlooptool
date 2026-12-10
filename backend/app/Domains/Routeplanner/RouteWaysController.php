<?php

namespace App\Domains\Routeplanner;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * GET /api/route/ways: the walkable roads around a point, from the shared tile cache. The answer has the shape of an
 * Overpass answer ({"elements": [...]}), so the planner parses it as before.
 */
final class RouteWaysController
{
    public function __invoke(RouteWaysRequest $request, RouteTiles $tiles): JsonResponse
    {
        $lat = (float) $request->validated('lat');
        $lon = (float) $request->validated('lon');
        $radius = (int) $request->validated('radius');

        $covering = $tiles->covering($lat, $lon, $radius);
        $max = config('routeplanner.max_tiles');
        if (count($covering) > (is_int($max) ? $max : 64)) {
            return new JsonResponse(['error' => 'too_large', 'message' => 'Het gebied is te groot.'], 422);
        }

        try {
            $result = $tiles->ways($covering);
        } catch (RuntimeException) {
            return new JsonResponse(['error' => 'overpass_unavailable', 'message' => 'Wegenkaart tijdelijk niet beschikbaar, probeer het zo opnieuw.'], 502);
        }

        return (new JsonResponse([
            'elements' => $result['ways'],
            'tiles' => ['total' => count($covering), 'cached' => $result['cached'], 'stale' => $result['stale']],
        ]))->header('Cache-Control', 'private, max-age=600');
    }
}
