<?php

namespace App\Domains\Watch;

use App\Domains\Integrations\IntegrationStore;

/**
 * Routes somebody sent to the watch. A route starts at home, and other routes never leave the device, so these are stored
 * encrypted and only the last few are kept.
 *
 * @phpstan-type SentRoute array{id: string, name: string, sentAt: int, points: non-empty-list<array{float, float}>}
 */
final class SentRoutes
{
    private const PROVIDER = 'garmin-watch-routes';

    private const KEEP = 5;

    public function __construct(private readonly IntegrationStore $store) {}

    /**
     * @return list<SentRoute> newest first
     */
    public function all(): array
    {
        /** @var list<SentRoute> $routes */
        $routes = $this->store->get(self::PROVIDER)['routes'] ?? [];

        return $routes;
    }

    /**
     * @param  non-empty-list<array{float, float}>  $points
     */
    public function add(string $name, array $points): void
    {
        $others = array_filter($this->all(), static fn (array $route): bool => $route['name'] !== $name);
        $route = ['id' => 'route-'.bin2hex(random_bytes(6)), 'name' => $name, 'sentAt' => now()->getTimestamp(), 'points' => $points];
        $this->store->put(self::PROVIDER, ['routes' => array_slice([$route, ...$others], 0, self::KEEP)]);
    }

    public function forget(): void
    {
        $this->store->forget(self::PROVIDER);
    }
}
