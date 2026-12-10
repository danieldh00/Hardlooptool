<?php

namespace Tests\Feature\Domains\Admin;

use App\Domains\Admin\AdminTokens;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Shared helpers: tokens and Bearer requests against /api/admin/v1.
 */
abstract class AdminTestCase extends TestCase
{
    use RefreshDatabase;

    protected const T = 1_765_000_000_000;

    protected function token(string $scope = 'write', string $name = 'Dashboard'): string
    {
        return app(AdminTokens::class)->create($name, $scope)['token'];
    }

    /**
     * @return array<string, string>
     */
    protected function bearer(string $token): array
    {
        return ['Authorization' => 'Bearer '.$token];
    }

    /**
     * @return array<string, mixed>
     */
    protected function training(string $name = 'Rustig'): array
    {
        return ['name' => $name, 'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 600]]];
    }
}
