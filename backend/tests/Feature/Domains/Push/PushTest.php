<?php

namespace Tests\Feature\Domains\Push;

use App\Domains\Push\PushService;
use App\Domains\Push\Subscription;
use App\Domains\Push\WebPushSender;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Mockery\MockInterface;
use Tests\TestCase;

final class PushTest extends TestCase
{
    use RefreshDatabase;

    /** @return array<string, mixed> */
    private function subscription(string $host = 'web.push.apple.com', string $path = '/abc'): array
    {
        $b64 = static fn (int $n): string => rtrim(strtr(base64_encode(str_repeat('a', $n)), '+/', '-_'), '=');

        return ['endpoint' => "https://{$host}{$path}", 'keys' => ['p256dh' => $b64(65), 'auth' => $b64(16)]];
    }

    public function test_guest_gets_401(): void
    {
        $this->getJson('/api/push/config')->assertUnauthorized();
        $this->postJson('/api/push/test')->assertUnauthorized();
    }

    public function test_config_creates_vapid_keys_once_and_hides_the_private_key(): void
    {
        $user = User::factory()->create();
        $first = $this->actingAs($user)->getJson('/api/push/config')->assertOk()->assertJsonMissingPath('vapid')->json('publicKey');
        $second = $this->actingAs($user)->getJson('/api/push/config')->json('publicKey');

        $this->assertIsString($first);
        $this->assertSame($first, $second);
    }

    public function test_subscribe_accepts_known_push_services_only_and_stores_encrypted(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user)->postJson('/api/push/subscribe', ['subscription' => $this->subscription('evil.example')])->assertUnprocessable();
        $this->actingAs($user)->postJson('/api/push/subscribe', ['subscription' => $this->subscription()])->assertOk()->assertJsonPath('devices', 1);
        $this->actingAs($user)->postJson('/api/push/subscribe', ['subscription' => $this->subscription()])->assertOk()->assertJsonPath('devices', 1);

        $payload = DB::table('push_subscriptions')->value('payload');
        $this->assertIsString($payload);
        $this->assertStringNotContainsString('web.push.apple.com', $payload);

        $this->actingAs($user)->postJson('/api/push/unsubscribe', ['endpoint' => 'https://web.push.apple.com/abc'])->assertOk()->assertJsonPath('devices', 0);
    }

    public function test_devices_are_limited_to_ten(): void
    {
        $user = User::factory()->create();
        foreach (range(1, 12) as $i) {
            $this->actingAs($user)->postJson('/api/push/subscribe', ['subscription' => $this->subscription(path: "/device-{$i}")])->assertOk();
        }

        $this->assertSame(10, DB::table('push_subscriptions')->count());
    }

    public function test_test_message_goes_to_every_device_and_removes_expired_ones(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user)->postJson('/api/push/subscribe', ['subscription' => $this->subscription(path: '/ok')])->assertOk();
        $this->actingAs($user)->postJson('/api/push/subscribe', ['subscription' => $this->subscription(path: '/gone')])->assertOk();
        $this->mock(WebPushSender::class, function (MockInterface $mock): void {
            $mock->shouldReceive('send')->twice()->andReturnUsing(static fn (Subscription $s): string => str_ends_with($s->endpoint, '/gone') ? 'gone' : 'sent');
        });

        $this->actingAs($user)->postJson('/api/push/test')->assertOk()->assertJsonPath('sent', 1)->assertJsonPath('removed', 1);
        $this->assertSame(1, DB::table('push_subscriptions')->count());
    }

    public function test_prefs_are_validated(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user)->postJson('/api/push/prefs', ['prefs' => ['dayTime' => '09:15', 'weekly' => false]])->assertOk()
            ->assertJsonPath('prefs.dayTime', '09:15')->assertJsonPath('prefs.weekly', false)->assertJsonPath('prefs.weeklyTime', '19:00');
    }

    public function test_the_minute_check_reads_the_trainings_only_when_something_can_be_due(): void
    {
        $this->actingAs(User::factory()->create())->postJson('/api/push/subscribe', ['subscription' => $this->subscription()])->assertOk();
        $reads = 0;
        DB::listen(static function (QueryExecuted $query) use (&$reads): void {
            $reads += str_contains($query->sql, 'from trainings') ? 1 : 0;
        });
        $at = static fn (string $time): CarbonImmutable => CarbonImmutable::parse('2026-12-11 '.$time, 'Europe/Amsterdam');

        app(PushService::class)->tick($at('07:00'));
        $this->assertSame(0, $reads);
        app(PushService::class)->tick($at('08:01'));
        $this->assertGreaterThan(0, $reads);
        $reads = 0;
        app(PushService::class)->tick($at('08:02'));
        $this->assertSame(0, $reads);
    }
}
