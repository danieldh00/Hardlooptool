<?php

namespace Tests\Feature\Domains\Admin;

use App\Domains\Admin\AdminTokens;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Symfony\Component\HttpFoundation\Response;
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

    /**
     * @param  TestResponse<Response>  $response
     */
    protected function idOf(TestResponse $response): string
    {
        $id = $response->json('id');
        $this->assertIsString($id);

        return $id;
    }

    /**
     * @param  TestResponse<Response>  $response
     */
    protected function versionOf(TestResponse $response): int
    {
        $version = $response->json('version');
        $this->assertIsInt($version);

        return $version;
    }

    /**
     * Ids of the items of a list response.
     *
     * @param  TestResponse<Response>  $response
     * @return list<mixed>
     */
    protected function itemIds(TestResponse $response): array
    {
        $items = $response->json('items');
        $this->assertIsArray($items);

        return array_values(array_column($items, 'id'));
    }
}
