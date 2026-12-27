<?php

namespace App\Domains\People;

use Illuminate\Auth\AuthenticationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;

/**
 * Takes what the Shortcuts app sends after a workout and stores the workouts in it: a GPX file with the route, or the loose heart
 * rates and distances of the last days. Validation is here and in the readers instead of a FormRequest, because a refusal also has
 * to reach the settings screen of the person.
 *
 * @phpstan-import-type Found from WorkoutFinder
 */
final class ReceiveSamplesController
{
    public function __invoke(Request $request, PersonFeeds $feeds, PersonWorkouts $workouts): JsonResponse
    {
        $feed = $feeds->authenticate($request->input('token')) ?? throw new AuthenticationException;
        $file = $request->hasFile('gpx') || $request->has('gpx');
        try {
            [$sent, $nothing] = $file ? [[WorkoutFile::read(self::gpx($request))], 'Route ontvangen, maar die training is van voor deze instelling.'] : self::samples($request);
        } catch (UnreadableSamples $e) {
            $feeds->received($feed['userId'], $e->getMessage());

            return new JsonResponse(['error' => 'invalid_samples', 'message' => $e->getMessage()], 422);
        }

        $found = array_values(array_filter(
            $sent,
            static fn (array $workout): bool => $workout['start'] >= $feed['startsAt']->getTimestamp() && $workout['end'] <= now()->getTimestamp() + 300,
        ));
        foreach ($found as $workout) {
            $workouts->store($feed['receiverId'], $workout);
        }
        $result = match (true) {
            $found === [] => $nothing,
            $file => 'Training met route ontvangen.',
            count($found) === 1 => '1 training gevonden.',
            default => count($found).' trainingen gevonden.',
        };
        $feeds->received($feed['userId'], $result);

        return new JsonResponse(['workouts' => count($found), 'message' => $result]);
    }

    /** The file as an upload, or its text when the shortcut was made with a text field. */
    private static function gpx(Request $request): string
    {
        $file = $request->file('gpx');
        if ($file instanceof UploadedFile) {
            return $file->isValid() ? (string) $file->get() : throw new UnreadableSamples('Het GPX-bestand is niet goed aangekomen.');
        }
        $text = $request->input('gpx');

        return is_string($text) ? $text : '';
    }

    /**
     * @return array{list<Found>, string} the workouts, and what to say when none of them counts
     *
     * @throws UnreadableSamples
     */
    private static function samples(Request $request): array
    {
        $heart = WatchSamples::read($request->input('hr'), $request->input('hr_time'), $request->input('hr_source'), 'Hartslag');
        $distance = WatchSamples::read($request->input('km'), $request->input('km_time'), $request->input('km_source'), 'Afstand');

        return [WorkoutFinder::find($heart, $distance), $heart === []
            ? 'Er kwam geen hartslag mee. Meestal was de iPhone vergrendeld; de volgende keer gaat het vanzelf goed.'
            : 'Hartslag ontvangen, geen training gevonden in deze dagen.'];
    }
}
