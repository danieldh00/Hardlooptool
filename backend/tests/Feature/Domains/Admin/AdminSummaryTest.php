<?php

namespace Tests\Feature\Domains\Admin;

use App\Domains\Admin\Summary\AdminSummary;

/**
 * Summary figures must equal the previous implementation (admin/summary.js) for fixed snapshots and a fixed "now".
 */
final class AdminSummaryTest extends AdminTestCase
{
    public function test_summary_matches_legacy_output(): void
    {
        $decoded = json_decode((string) file_get_contents(__DIR__.'/../../../Fixtures/admin-contract.json'), true, 512, JSON_THROW_ON_ERROR);
        $this->assertIsArray($decoded);
        /** @var array{now: int, cases: list<array{name: string, timeZone: string, snapshot: array{history: list<array<string, mixed>>, activities: list<array<string, mixed>>, trainings: list<array<string, mixed>>, profile: list<array<string, mixed>>}, output: array<string, mixed>}>} $summary */
        $summary = $decoded['summary'];
        $this->assertNotEmpty($summary['cases']);

        foreach ($summary['cases'] as $case) {
            $actual = json_decode((string) json_encode(AdminSummary::build($case['snapshot'], $case['timeZone'], $summary['now'])), true);
            $this->assertEquals($case['output'], $actual, $case['name']);
        }
    }

    public function test_summary_route_needs_token_and_returns_figures(): void
    {
        $this->getJson('/api/admin/v1/summary')->assertNotFound();

        $token = $this->token('read');
        $this->getJson('/api/admin/v1/summary')->assertUnauthorized();

        $response = $this->getJson('/api/admin/v1/summary', $this->bearer($token));
        $response->assertOk()->assertJsonStructure(['generatedAt', 'weekKm', 'weekRuns', 'streakWeeks', 'predicted5k']);
    }
}
