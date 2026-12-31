import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:lucide_icons/lucide_icons.dart';
import 'package:video_player/video_player.dart';
import '../../core/constants/constants.dart';
import '../../routes.dart';

/// Onboarding Screen — First screen shown to new users.
class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({Key? key}) : super(key: key);

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen>
    with SingleTickerProviderStateMixin {
  late AnimationController _animController;
  late Animation<double> _fadeIn;
  late Animation<Offset> _slideUp;

  // Nullable to safely guard against use-after-dispose
  VideoPlayerController? _videoController;
  bool _videoError = false;

  static const _assetName = 'assets/plant_growth_new.mp4';

  @override
  void initState() {
    super.initState();

    // ── Entrance animation ──────────────────────────────────────
    _animController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1200),
    );
    _fadeIn = CurvedAnimation(parent: _animController, curve: Curves.easeOut);
    _slideUp = Tween<Offset>(
      begin: const Offset(0, 0.15),
      end: Offset.zero,
    ).animate(
      CurvedAnimation(parent: _animController, curve: Curves.easeOutCubic),
    );
    _animController.forward();

    // ── Video init (deferred so context is fully ready) ─────────
    WidgetsBinding.instance.addPostFrameCallback((_) => _initVideo());
  }

  /// Initialises the video player with a platform-aware URL strategy and
  /// robust mounted-checks to prevent setState after dispose.
  Future<void> _initVideo() async {
    if (!mounted) return;

    final VideoPlayerController controller;

    if (kIsWeb) {
      // On Flutter Web, bundled assets are served under `assets/<asset-key>`.
      // The asset key already starts with `assets/`, so the real URL has the
      // prefix twice (…/assets/assets/plant_growth_new.mp4). Resolve against
      // the page's base URL so it works under any hosting sub-path.
      final Uri assetUri = Uri.base.resolve('assets/$_assetName');
      controller = VideoPlayerController.networkUrl(assetUri);
    } else {
      controller = VideoPlayerController.asset(_assetName);
    }

    // Store reference so dispose() can clean it up even if init is pending
    _videoController = controller;

    try {
      await controller.initialize();
      if (!mounted) return; // Widget disposed while awaiting

      await controller.setLooping(false);
      await controller.setVolume(0.0);
      await controller.play();

      if (mounted) setState(() {});
    } catch (e) {
      debugPrint('OnboardingScreen: video init failed — $e');
      if (mounted) setState(() => _videoError = true);
    }
  }

  @override
  void dispose() {
    _animController.dispose();
    _videoController?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final screenHeight = MediaQuery.of(context).size.height;

    return Scaffold(
      backgroundColor: Colors.white,
      body: SafeArea(
        child: FadeTransition(
          opacity: _fadeIn,
          child: SlideTransition(
            position: _slideUp,
            child: LayoutBuilder(
              builder: (context, constraints) => SingleChildScrollView(
                child: ConstrainedBox(
                  constraints:
                      BoxConstraints(minHeight: constraints.maxHeight),
                  child: IntrinsicHeight(
                    child: Column(
                      children: [
                        SizedBox(height: screenHeight * 0.10),

                // ── Video ────────────────────────────────────────
                _buildVideoWidget(),

                SizedBox(height: screenHeight * 0.06),

                // ── Headline ─────────────────────────────────────
                const Text(
                  'Grow with Sherize',
                  style: TextStyle(
                    color: Colors.black87,
                    fontSize: 32,
                    fontWeight: FontWeight.w700,
                    letterSpacing: -0.5,
                  ),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 12),
                const Padding(
                  padding: EdgeInsets.symmetric(horizontal: 32),
                  child: Text(
                    'Join our network. Complete tasks, earn securely, and let your career blossom.',
                    style: TextStyle(
                      color: Colors.black54,
                      fontSize: 15,
                      height: 1.6,
                    ),
                    textAlign: TextAlign.center,
                  ),
                ),
                const SizedBox(height: 48),

                // ── Get Started Button ────────────────────────────
                Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSizes.screenPaddingH,
                  ),
                  child: SizedBox(
                    width: double.infinity,
                    height: 56,
                    child: ElevatedButton(
                      onPressed: () => Navigator.of(context)
                          .pushReplacementNamed(AppRoutes.login),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: AppColors.primary,
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(
                          borderRadius:
                              BorderRadius.circular(AppSizes.radiusLg),
                        ),
                        elevation: 8,
                        shadowColor: AppColors.primary.withValues(alpha: 0.3),
                      ),
                      child: const Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Text(
                            'Get Started',
                            style: TextStyle(
                              fontSize: 18,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          SizedBox(width: 8),
                          Icon(LucideIcons.arrowRight, size: 22),
                        ],
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 12),

                // ── Admin Login Link ──────────────────────────────
                TextButton(
                  onPressed: () =>
                      Navigator.of(context).pushNamed(AppRoutes.adminLogin),
                  child: const Text(
                    'Admin? Login here',
                    style: TextStyle(
                      color: Colors.black54,
                      fontSize: 14,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ),
                const Spacer(),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildVideoWidget() {
    final double size = MediaQuery.of(context).size.width * 0.85;
    final vc = _videoController;
    final bool ready = vc != null && vc.value.isInitialized;

    return Center(
      child: SizedBox(
        width: size,
        height: size,
        child: _videoError
            // Graceful fallback if video fails on this platform
            ? const SizedBox.shrink()
            : ready
                ? FittedBox(
                    fit: BoxFit.cover,
                    child: SizedBox(
                      width: vc.value.size.width,
                      height: vc.value.size.height,
                      child: VideoPlayer(vc),
                    ),
                  )
                : const Center(
                    child: CircularProgressIndicator(
                      color: AppColors.primary,
                      strokeWidth: 2,
                    ),
                  ),
      ),
    );
  }
}
