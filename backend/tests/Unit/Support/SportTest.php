<?php

namespace Tests\Unit\Support;

use App\Support\Sport;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class SportTest extends TestCase
{
    /**
     * @return array<string, array{0: ?string, 1: Sport}>
     */
    public static function providerNames(): array
    {
        return [
            'strava run' => ['Run', Sport::Run],
            'strava trail' => ['TrailRun', Sport::Run],
            'strava virtual run' => ['VirtualRun', Sport::Run],
            'garmin running' => ['running', Sport::Run],
            'garmin treadmill' => ['treadmill_running', Sport::Run],
            'strava ride' => ['Ride', Sport::Ride],
            'strava mtb' => ['MountainBikeRide', Sport::Ride],
            'strava gravel' => ['GravelRide', Sport::Ride],
            'garmin cycling' => ['road_biking', Sport::Ride],
            'strava swim' => ['Swim', Sport::Swim],
            'garmin pool' => ['lap_swimming', Sport::Swim],
            'strava walk' => ['Walk', Sport::Walk],
            'garmin walking' => ['walking', Sport::Walk],
            'strava hike' => ['Hike', Sport::Hike],
            'garmin hiking' => ['hiking', Sport::Hike],
            'strava weights' => ['WeightTraining', Sport::Strength],
            'garmin strength' => ['strength_training', Sport::Strength],
            'strava yoga' => ['Yoga', Sport::Mobility],
            'unknown' => ['Rowing', Sport::Other],
            'null' => [null, Sport::Other],
        ];
    }

    #[DataProvider('providerNames')]
    public function test_provider_names_map_to_a_sport(?string $name, Sport $expected): void
    {
        $this->assertSame($expected, Sport::fromProvider($name));
    }

    public function test_client_values_are_validated(): void
    {
        $this->assertSame(Sport::Walk, Sport::fromClient('walk'));
        $this->assertNull(Sport::fromClient('Walk'));
        $this->assertNull(Sport::fromClient(null));
        $this->assertNull(Sport::fromClient(5));
    }
}
