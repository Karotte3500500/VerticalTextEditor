namespace VerticalTextEditor.Views;

internal static class EditorNavigation
{
    // Android's NavigateToString defaults to http://localhost/, which the
    // navigation guard must block even while the editor is starting up.
    public static Uri? BaseUri(bool android) => android ? new Uri("about:blank") : null;

    public static bool CanNavigate(Uri? request, bool ready) =>
        !ready && request?.Scheme is null or "about" or "data";
}
