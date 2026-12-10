<?php

namespace App\Domains\Push;

use Illuminate\Foundation\Http\FormRequest;

/** The subscription itself is checked in Subscription::fromInput (known push services, key lengths). */
final class SubscribeRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return ['subscription' => ['required', 'array'], 'subscription.endpoint' => ['required', 'string', 'max:1000'], 'subscription.keys' => ['required', 'array']];
    }
}
