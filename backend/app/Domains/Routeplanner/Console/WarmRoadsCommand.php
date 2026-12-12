<?php

namespace App\Domains\Routeplanner\Console;

use App\Domains\Routeplanner\RouteTiles;
use Illuminate\Console\Command;
use RuntimeException;

/**
 * Fills (and refreshes) the road tile cache around the configured home areas, so a route request there never waits for Overpass.
 */
final class WarmRoadsCommand extends Command
{
    protected $signature = 'routeplanner:warm {--rounds=15 : Maximum number of rounds per area}';

    protected $description = 'Preload the OpenStreetMap road tiles around the home areas into the shared cache';

    public function handle(RouteTiles $tiles): int
    {
        $areas = config('routeplanner.warm_areas');
        $failed = false;
        foreach (is_array($areas) ? $areas : [] as $area) {
            if (! is_array($area) || ! is_numeric($area['lat'] ?? null) || ! is_numeric($area['lon'] ?? null) || ! is_numeric($area['radius'] ?? null)) {
                continue;
            }
            $covering = $tiles->covering((float) $area['lat'], (float) $area['lon'], (int) $area['radius']);
            $name = is_string($area['name'] ?? null) ? $area['name'] : 'area';
            $this->info("{$name}: ".count($covering).' tiles');

            $done = false;
            for ($round = 1; $round <= max(1, (int) $this->option('rounds')); $round++) {
                try {
                    $result = $tiles->ways($covering);
                } catch (RuntimeException $error) {
                    $this->warn("{$name}: round {$round} failed: ".$error->getMessage());
                    break;
                }
                $this->line("{$name}: round {$round}, fetched {$result['fetched']}, missing {$result['missing']}");
                if ($result['missing'] === 0) {
                    $done = true;
                    break;
                }
            }
            $failed = $failed || ! $done;
        }

        return $failed ? self::FAILURE : self::SUCCESS;
    }
}
