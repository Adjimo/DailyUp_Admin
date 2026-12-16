Pod::Spec.new do |s|
  s.name = 'DailyUpFocusPlugin'; s.version = '0.1.0'; s.summary = 'Mode Focus natif (Screen Time)'; s.license = 'MIT'
  s.homepage = 'https://example.invalid'; s.author = 'DailyUp'; s.source = { :git => '', :tag => s.version.to_s }
  s.source_files = '*.{swift,h,m}'; s.ios.deployment_target = '16.0'
  s.dependency 'Capacitor'; s.swift_version = '5.1'
end
