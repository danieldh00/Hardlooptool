<?php

namespace App\Domains\Watch;

use App\Domains\Sync\SyncService;
use App\Support\Sport;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use InvalidArgumentException;
use Symfony\Component\HttpFoundation\JsonResponse;

/**
 * Apple `.workout` download. `id` is an own training or 'preset-<presetId>'. Presets only exist in the SPA, so the SPA
 * sends the plan it built (`plan` = base64url JSON of toWatchPlan); for own trainings the stored record wins when the
 * server knows it. iOS recognizes the file by its extension, not by its MIME type.
 */
final class WatchWorkoutController
{
    public function __invoke(Request $request, SyncService $sync, string $id): Response|JsonResponse
    {
        $plan = null;
        if (! str_starts_with($id, 'preset-')) {
            $snapshot = $sync->snapshot();
            foreach (is_array($snapshot['trainings'] ?? null) ? $snapshot['trainings'] : [] as $training) {
                if (is_array($training) && ($training['id'] ?? null) === $id && empty($training['deleted'])) {
                    if (Sport::of($training) !== Sport::Run) {
                        return new JsonResponse(['error' => 'invalid_workout', 'message' => 'Alleen hardlooptrainingen kunnen naar de Watch.'], 400);
                    }
                    $plan = WatchPlan::fromTraining($training, WatchPlan::isDuo($training) && self::hasRunners($snapshot['profile'] ?? null));
                    break;
                }
            }
        }
        $encoded = $request->query('plan');
        if ($plan === null && is_string($encoded) && $encoded !== '') {
            $json = base64_decode(strtr($encoded, '-_', '+/'), true);
            $decoded = $json === false ? null : json_decode($json, true);
            $plan = is_array($decoded) ? $decoded : null;
        }
        if ($plan === null) {
            return new JsonResponse(['error' => 'not_found', 'message' => 'Training niet gevonden. Synchroniseer eerst.'], 404);
        }

        try {
            $file = WorkoutFile::encode($plan);
        } catch (InvalidArgumentException $e) {
            return new JsonResponse(['error' => 'invalid_workout', 'message' => $e->getMessage()], 400);
        }

        return new Response($file, 200, [
            'Content-Type' => 'application/octet-stream',
            'Content-Disposition' => 'attachment; filename="training.workout"',
            'Cache-Control' => 'no-store',
        ]);
    }

    /** True when the shared profile says who run together. */
    private static function hasRunners(mixed $profiles): bool
    {
        foreach (is_array($profiles) ? $profiles : [] as $profile) {
            if (is_array($profile) && ($profile['id'] ?? null) === 'athlete' && empty($profile['deleted'])) {
                return ! empty($profile['runners']);
            }
        }

        return false;
    }
}
