<?php

declare(strict_types=1);

namespace Kanboard\Plugin\LullAquarium\Test;

use PHPUnit\Framework\TestCase;

/**
 * The shared CI workflow runs PHPUnit only. The saver is JavaScript, tested with `node --test`,
 * so this runs that suite from here and fails when it does.
 */
final class NodeSuiteTest extends TestCase
{
    public function testTheNodeSuitePasses(): void
    {
        $version = [];
        $status = 1;
        exec('node --version 2>/dev/null', $version, $status);
        if ($status !== 0 || version_compare(ltrim($version[0] ?? '0', 'v'), '22.18.0', '<')) {
            self::markTestSkipped('Node 22.18 or newer is not on the PATH.');
        }

        $root = dirname(__DIR__);
        $output = [];
        exec('cd '.escapeshellarg($root).' && node --test '.escapeshellarg('Test/js/*.test.mjs').' 2>&1', $output, $status);
        $summary = implode("\n", array_slice($output, -12));

        self::assertSame(0, $status, "node --test failed:\n".implode("\n", array_slice($output, -80)));
        self::assertMatchesRegularExpression('/^# fail 0$/m', $summary);
        self::assertDoesNotMatchRegularExpression('/^# pass 0$/m', $summary);
    }
}
