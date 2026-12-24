/*
 * File > Save as GIF: colors and transparency of saved frames.
 */
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const h = require('./helpers.js');

const WIDTH = 200;
const HEIGHT = 150;

for (const transparency of [true, false]) {
	test('saved GIF has no wrong pixels, transparency: ' + transparency, async ({ page }) => {
		const report = await h.open_app(page);
		await page.evaluate(async ({ width, height, transparency }) => {
			var config = window.AppConfig;
			config.WIDTH = width;
			config.HEIGHT = height;
			config.TRANSPARENCY = transparency;
			//smooth opaque image, then a circle
			var draw = [
				(x, y) => [90 + 60 * x / width, 110 + 40 * y / height, 120, 255],
				(x, y) => [200 * x / width, 30, 20, Math.hypot(x - 100, y - 75) < 50 ? 255 : 0],
			];
			window.__sources = [];
			for (var get_color of draw) {
				var canvas = document.createElement('canvas');
				canvas.width = width;
				canvas.height = height;
				var ctx = canvas.getContext('2d');
				var image = ctx.createImageData(width, height);
				for (var i = 0; i < width * height; i++)
					image.data.set(get_color(i % width, Math.floor(i / width)), i * 4);
				ctx.putImageData(image, 0, 0);
				window.__sources.push(image.data);
				await window.Layers.insert({
					type: 'image', name: 'frame', data: canvas.toDataURL(), x: 0, y: 0,
					width: width, height: height, width_original: width, height_original: height,
				}, false);
			}
			//only frames of this test
			for (var layer of config.layers)
				layer.visible = layer.name == 'frame';
		}, { width: WIDTH, height: HEIGHT, transparency });

		const download = page.waitForEvent('download');
		await page.evaluate(() => window.Layers.Base_gui.modules['file/save'].save_action({
			name: 'test.gif', type: 'GIF', layers: 'All', quality: 90, delay: 100,
		}));
		const bytes = [...fs.readFileSync(await (await download).path())];

		const frames = await page.evaluate(async ({ bytes, width, height, transparency }) => {
			var decoder = new ImageDecoder({ data: new Uint8Array(bytes), type: 'image/gif' });
			await decoder.tracks.ready;
			var result = [];
			for (var n = 0; n < decoder.tracks.selectedTrack.frameCount; n++) {
				var { image } = await decoder.decode({ frameIndex: n });
				var canvas = document.createElement('canvas');
				canvas.width = width;
				canvas.height = height;
				var ctx = canvas.getContext('2d');
				ctx.drawImage(image, 0, 0);
				var pixels = ctx.getImageData(0, 0, width, height).data;
				var source = window.__sources[n];
				var wrong_alpha = 0;
				var wrong_color = 0;
				for (var i = 0; i < pixels.length; i += 4) {
					var visible = source[i + 3] > 0;
					if (pixels[i + 3] != (visible || !transparency ? 255 : 0))
						wrong_alpha++;
					if (!visible && transparency)
						continue;
					for (var c = 0; c < 3; c++) {
						if (Math.abs(pixels[i + c] - (visible ? source[i + c] : 255)) > 40) {
							wrong_color++;
							break;
						}
					}
				}
				result.push({ wrong_alpha, wrong_color });
			}
			return result;
		}, { bytes, width: WIDTH, height: HEIGHT, transparency });

		const correct = { wrong_alpha: 0, wrong_color: 0 };
		expect(frames).toEqual([correct, correct]);
		expect(report.errors).toEqual([]);
		expect(await h.get_alert_errors(page)).toEqual([]);
	});
}
