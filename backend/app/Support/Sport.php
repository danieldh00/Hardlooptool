<?php

namespace App\Support;

/**
 * The sports the app knows. Values are stored in saved data: never rename them.
 * A record without a sport is a run (everything before this field existed).
 */
enum Sport: string
{
    case Run = 'run';
    case Ride = 'ride';
    case Swim = 'swim';
    case Walk = 'walk';
    case Hike = 'hike';
    case Strength = 'strength';
    case Mobility = 'mobility';
    case Other = 'other';

    /** The name in Dutch texts, as SPORT_NAMES in the SPA. */
    public function label(): string
    {
        return match ($this) {
            self::Run => 'Hardlopen',
            self::Ride => 'Fietsen',
            self::Swim => 'Zwemmen',
            self::Walk => 'Wandelen',
            self::Hike => 'Hiken',
            self::Strength => 'Kracht',
            self::Mobility => 'Mobiliteit',
            self::Other => 'Overig',
        };
    }

    /**
     * The sport of a stored training or history record; without a (known) sport it is a run.
     *
     * @param  array<mixed, mixed>  $record
     */
    public static function of(array $record): self
    {
        return self::fromClient($record['sport'] ?? null) ?? self::Run;
    }

    /**
     * A valid sport value from a client, or null when absent or unknown.
     */
    public static function fromClient(mixed $value): ?self
    {
        return is_string($value) ? self::tryFrom($value) : null;
    }

    /**
     * Maps the sport name of Strava (sport_type) or Garmin (activity type key) to a sport.
     */
    public static function fromProvider(?string $name): self
    {
        $key = strtolower(preg_replace('/[^A-Za-z]/', '', (string) $name) ?? '');

        return match (true) {
            in_array($key, ['run', 'trailrun', 'virtualrun', 'running', 'trailrunning', 'treadmillrunning', 'virtualrunning'], true),
            str_contains($key, 'running') => self::Run,
            str_contains($key, 'ride'), str_contains($key, 'cycling'), str_contains($key, 'biking'),
            in_array($key, ['handcycle', 'velomobile', 'ebikeride', 'emountainbikeride'], true) => self::Ride,
            str_contains($key, 'swim') => self::Swim,
            $key === 'walk', $key === 'walking', $key === 'casualwalking', $key === 'speedwalking' => self::Walk,
            $key === 'hike', $key === 'hiking' => self::Hike,
            in_array($key, ['weighttraining', 'crossfit', 'strengthtraining', 'hiit', 'highintensityintervaltraining'], true) => self::Strength,
            in_array($key, ['yoga', 'pilates', 'stretching', 'mobility'], true) => self::Mobility,
            default => self::Other,
        };
    }
}
