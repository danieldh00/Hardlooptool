<?php

namespace Tests\Feature\Domains\Calendar;

use App\Domains\Calendar\IcsFeed;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

final class IcsFeedTest extends TestCase
{
    use RefreshDatabase;

    public function test_info_needs_login_and_feed_needs_the_secret_token(): void
    {
        $this->getJson('/api/calendar/info')->assertUnauthorized();
        $this->get('/api/calendar/'.str_repeat('a', 32).'.ics')->assertNotFound();

        $path = $this->actingAs(User::factory()->create())->getJson('/api/calendar/info')->assertOk()->json('path');
        $this->assertSame('api/calendar/'.IcsFeed::token().'.ics', $path);
    }

    public function test_feed_has_one_all_day_event_per_planned_day(): void
    {
        $this->actingAs(User::factory()->create())->postJson('/api/sync', ['trainings' => [[
            'id' => 'training-1', 'updatedAt' => (int) (microtime(true) * 1000), 'name' => 'Duur, rustig',
            'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 1800]], 'plannedDates' => ['2026-12-12'],
        ]]])->assertOk();

        $response = $this->get('/api/calendar/'.IcsFeed::token().'.ics')->assertOk();
        $body = $response->getContent();
        $this->assertIsString($body);
        $this->assertStringContainsString('text/calendar', (string) $response->headers->get('Content-Type'));
        $this->assertStringContainsString('DTSTART;VALUE=DATE:20261212', $body);
        $this->assertStringContainsString('DTEND;VALUE=DATE:20261213', $body);
        $this->assertStringContainsString('SUMMARY:🏃 Duur\, rustig', $body);
    }

    public function test_lines_are_folded_at_75_octets_without_splitting_a_character(): void
    {
        $folded = IcsFeed::fold('SUMMARY:'.str_repeat('é', 60));

        foreach (explode("\r\n", $folded) as $line) {
            $this->assertLessThanOrEqual(75, strlen($line));
        }
        $this->assertSame('SUMMARY:'.str_repeat('é', 60), str_replace("\r\n ", '', $folded));
    }
}
