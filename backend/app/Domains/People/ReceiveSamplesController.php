<?php

namespace App\Domains\People;

use Illuminate\Auth\AuthenticationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Takes the heart rates and distances of the last days from the Shortcuts app and stores the workouts found in them. Validation is
 * here and in WatchSamples instead of a FormRequest, because a refusal also has to reach the settings screen of the person.
 */
final class ReceiveSamplesController
{
    public function __invoke(Request $request, PersonFeeds $feeds, PersonWorkouts $workouts): JsonResponse
    {
        $feed = $feeds->authenticate($request->input('token')) ?? throw new AuthenticationException;
        try {
            $heart = WatchSamples::read($request->input('hr'), $request->input('hr_time'), $request->input('hr_source'), 'Hartslag');
            $distance = WatchSamples::read($request->input('km'), $request->input('km_time'), $request->input('km_source'), 'Afstand');
        } catch (UnreadableSamples $e) {
            $feeds->received($feed['userId'], $e->getMessage());

            return new JsonResponse(['error' => 'invalid_samples', 'message' => $e->getMessage()], 422);
        }

        $found = array_values(array_filter(
            WorkoutFinder::find($heart, $distance),
            static fn (array $workout): bool => $workout['start'] >= $feed['startsAt']->getTimestamp() && $workout['end'] <= now()->getTimestamp() + 300,
        ));
        foreach ($found as $workout) {
            $workouts->store($feed['userId'], $workout);
        }
        $result = match (true) {
            $heart === [] => 'Er kwam geen hartslag mee. Meestal was de iPhone vergrendeld; de volgende keer gaat het vanzelf goed.',
            $found === [] => 'Hartslag ontvangen, geen training gevonden in deze dagen.',
            count($found) === 1 => '1 training gevonden.',
            default => count($found).' trainingen gevonden.',
        };
        $feeds->received($feed['userId'], $result);

        return new JsonResponse(['workouts' => count($found), 'message' => $result]);
    }
}
