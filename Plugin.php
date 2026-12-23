<?php

namespace Kanboard\Plugin\LullAquarium;

use Kanboard\Core\Plugin\Base;

/**
 * LullAquarium — a fish-tank screensaver for Lull. Registers one saver on Lull's
 * `lull:screensavers` hook; everything else is the ES module in Assets/js, which Lull loads
 * in its overlay with its own copy of three.js. No routes, no settings, no storage.
 *
 * @author  Carmelo Santana
 * @license MIT
 */
class Plugin extends Base
{
    /** Seats of the 2026-12-22 trial: folder => [name, plays in rotation]. The judges gave the ones left out under 60. */
    private const ENTRIES = [
        'astra' => ['Astra', true],
        'fable' => ['Fable', true],
        'glm' => ['GLM', true],
        'muse' => ['Muse', false],
    ];

    public function initialize()
    {
        $this->hook->on('lull:screensavers', function (): array {
            $shared = ['collection' => 'aquarium', 'version' => $this->getPluginVersion()];
            $out = [[
                'id' => 'aquarium',
                'name' => 'Aquarium (Opus)',
                'module' => 'plugins/LullAquarium/Assets/js/aquarium.js',
                'thumbnail' => 'plugins/LullAquarium/Assets/img/aquarium.png',
                'spec' => 'plugins/LullAquarium/spec.json',
                'meta' => 'plugins/LullAquarium/meta.json',
                'rotation' => true,
            ] + $shared];
            foreach (self::ENTRIES as $seat => [$name, $rotation]) {
                $dir = 'plugins/LullAquarium/entries/'.$seat;
                $out[] = [
                    'id' => 'aquarium-'.$seat,
                    'name' => 'Aquarium ('.$name.')',
                    'module' => $dir.'/index.js',
                    'thumbnail' => $dir.'/thumb.webp',
                    'spec' => $dir.'/spec.json',
                    'meta' => $dir.'/meta.json',
                    'rotation' => $rotation,
                ] + $shared;
            }
            return $out;
        });
    }

    public function getPluginName(): string
    {
        return 'LullAquarium';
    }

    public function getPluginDescription(): string
    {
        return t('A calm, procedural fish-tank screensaver for Lull: five invented species schooling over sand, kelp, caustics and god rays.');
    }

    public function getPluginAuthor(): string
    {
        return 'Carmelo Santana';
    }

    // The version lives only in plugin.json; the release workflow checks the tag against it.
    public function getPluginVersion(): string
    {
        static $version;

        return $version ??= (string) (json_decode((string) file_get_contents(__DIR__.'/plugin.json'), true)['version'] ?? '');
    }

    public function getCompatibleVersion(): string
    {
        return '>=1.2.47';
    }

    public function getPluginHomepage(): string
    {
        return 'https://github.com/carmelosantana/kanboard-lull-aquarium';
    }

    public function getPluginLicense(): string
    {
        return 'MIT';
    }
}
