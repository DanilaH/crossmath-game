import unittest

from native_events import launch_events


class LaunchEventsTest(unittest.TestCase):
    def test_old_loaded_does_not_make_new_process_ready(self):
        trace = """82.981 3043 3043 I CrossmathBannerQA: banner.loaded
98.001 1543 1543 I CrossmathBannerCheck: LAUNCH_2
99.000 4237 4237 I CrossmathBannerQA: banner.request
100.001 3043 3043 I CrossmathBannerQA: banner.loaded
"""
        self.assertIn("banner.request", launch_events(trace, "LAUNCH_2", 4237))
        self.assertNotIn("banner.loaded", launch_events(trace, "LAUNCH_2", 4237))
        trace += "114.601 4237 4237 I CrossmathBannerQA: banner.loaded\n"
        self.assertIn("banner.loaded", launch_events(trace, "LAUNCH_2", 4237))

    def test_previous_presentation_does_not_discharge_current_wait(self):
        trace = """98.000 1543 1543 I CrossmathBannerCheck: LAUNCH_2
99.000 4237 4237 I CrossmathAdsDemo: fullscreen.dismissed
100.001 1543 1543 I CrossmathBannerCheck: SHOW_2
101.010 3043 3043 I CrossmathAdsDemo: fullscreen.dismissed
"""
        self.assertNotIn("fullscreen.dismissed", launch_events(trace, "LAUNCH_2", 4237, "SHOW_2"))
        self.assertEqual("", launch_events(trace, "LAUNCH_2", 4237, "SHOW_ABSENT"))
        trace += "104.003 4237 4237 I CrossmathAdsDemo: fullscreen.dismissed\n"
        self.assertIn("fullscreen.dismissed", launch_events(trace, "LAUNCH_2", 4237, "SHOW_2"))
