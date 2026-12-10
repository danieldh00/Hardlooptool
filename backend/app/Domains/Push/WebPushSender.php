<?php

namespace App\Domains\Push;

use Minishlink\WebPush\Subscription as WebPushSubscription;
use Minishlink\WebPush\WebPush;

/**
 * Sends one message to one device through the push service (RFC 8291 encryption and VAPID by minishlink/web-push).
 * Not final so tests can replace it.
 */
class WebPushSender
{
    /**
     * @param  array{publicKey: string, privateKey: string}  $vapid
     * @param  array{title: string, body: string, url: string, tag: string}  $message
     * @return 'sent'|'gone'|'failed'
     */
    public function send(Subscription $subscription, array $vapid, string $subject, array $message): string
    {
        $webPush = new WebPush(['VAPID' => ['subject' => $subject, 'publicKey' => $vapid['publicKey'], 'privateKey' => $vapid['privateKey']]]);
        $report = $webPush->sendOneNotification(
            WebPushSubscription::create(['endpoint' => $subscription->endpoint, 'publicKey' => $subscription->p256dh, 'authToken' => $subscription->auth, 'contentEncoding' => 'aes128gcm']),
            json_encode($message, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            ['TTL' => 3600],
        );
        if ($report->isSuccess()) {
            return 'sent';
        }

        return $report->isSubscriptionExpired() ? 'gone' : 'failed';
    }
}
