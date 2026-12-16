// iOS : Screen Time (FamilyControls + ManagedSettings). Nécessite l'entitlement « Family Controls (Distribution) » demandé à Apple
// et la capability « Family Controls » dans Xcode. Les apps sont choisies via le sélecteur SYSTÈME (jetons opaques : on ne voit pas la liste).
// Téléphone, Messages, Réglages… ne sont pas bloquables par Apple. Tout est désactivé par défaut : rien ne se passe avant start().
import Capacitor
import FamilyControls
import ManagedSettings
import SwiftUI

@objc(DailyUpFocusPlugin)
public class DailyUpFocusPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DailyUpFocusPlugin"
    public let jsName = "DailyUpFocus"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "requestPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pickApps", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "emergencyPause", returnType: CAPPluginReturnPromise)
    ]
    private let store = ManagedSettingsStore()
    private let defaultsKey = "dailyup.focus.selection"
    private var pauseTimer: Timer?

    private func loadSelection() -> FamilyActivitySelection {
        guard let d = UserDefaults.standard.data(forKey: defaultsKey), let s = try? JSONDecoder().decode(FamilyActivitySelection.self, from: d) else { return FamilyActivitySelection(includeEntireCategory: true) }
        return s
    }
    private func saveSelection(_ s: FamilyActivitySelection) { if let d = try? JSONEncoder().encode(s) { UserDefaults.standard.set(d, forKey: defaultsKey) } }
    private func shield() {   // tout est bloqué SAUF la sélection « autorisées »
        let s = loadSelection()
        store.shield.applicationCategories = .all(except: s.applicationTokens)
        store.shield.webDomainCategories = .all(except: s.webDomainTokens)
    }
    private func unshield() { store.clearAllSettings() }

    @objc func requestPermission(_ call: CAPPluginCall) {
        Task { do { try await AuthorizationCenter.shared.requestAuthorization(for: .individual); call.resolve(["granted": true]) }
               catch { call.resolve(["granted": false]) } }   // refus : on ne réinsiste pas
    }
    // Sélecteur système : l'utilisateur choisit les apps AUTORISÉES pendant le Focus.
    @objc func pickApps(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let model = SelectionModel(self.loadSelection())
            let host = UIHostingController(rootView: PickerView(model: model) { [weak self] in
                self?.saveSelection(model.selection); self?.bridge?.viewController?.dismiss(animated: true)
                call.resolve(["count": model.selection.applicationTokens.count])
            })
            host.isModalInPresentation = true   // fermeture par « OK » seulement, pour que l'appel réponde toujours
            self.bridge?.viewController?.present(host, animated: true)
        }
    }
    @objc func start(_ call: CAPPluginCall) {
        guard AuthorizationCenter.shared.authorizationStatus == .approved else { call.reject("permission"); return }
        shield(); call.resolve()
    }
    @objc func stop(_ call: CAPPluginCall) { pauseTimer?.invalidate(); unshield(); call.resolve() }
    // Pause d'urgence : lève le blocage N minutes puis le remet (tant que l'app tourne ; sinon il reste levé : cas sûr pour l'utilisateur).
    @objc func emergencyPause(_ call: CAPPluginCall) {
        let min = call.getInt("minutes") ?? 5
        unshield(); pauseTimer?.invalidate()
        pauseTimer = Timer.scheduledTimer(withTimeInterval: Double(min) * 60, repeats: false) { [weak self] _ in self?.shield() }
        call.resolve()
    }
}
final class SelectionModel: ObservableObject { @Published var selection: FamilyActivitySelection; init(_ s: FamilyActivitySelection) { selection = s } }
struct PickerView: View {
    @ObservedObject var model: SelectionModel; var done: () -> Void
    var body: some View { NavigationView { FamilyActivityPicker(selection: $model.selection).navigationTitle("Apps autorisées").toolbar { Button("OK", action: done) } } }
}
