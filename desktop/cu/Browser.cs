// Existing browser windows: traverse browser chrome separately from the
// website. In-page ARIA tabs must never be treated as browser tabs.
public static partial class PiWindow {
    static bool AddressFocused(){
        if(!AllowTransfer||AdminScope||Dialog||observedFocus==null||observedFocus.role!="Edit")return false;
        if(!System.Text.RegularExpressions.Regex.IsMatch(observedFocus.name??"",
            @"^(地址和搜索栏|地址栏和搜索栏|Address and search bar)$",System.Text.RegularExpressions.RegexOptions.IgnoreCase))return false;
        try{
            var walker=TreeWalker.ControlViewWalker;
            var node=observedFocus.node;
            for(int i=0;i<20&&node!=null;i++,node=walker.GetParent(node)){
                if(node.Current.ControlType==ControlType.Document)return false;
                if(Automation.Compare(node,root))return true;
            }
        }catch(ElementNotAvailableException){}
        return false;
    }
    // Only inspect the browser frame, never the page or a descendant ARIA label.
    public static bool ChromePrivate(long handle,int pid){
        var h=new IntPtr(handle);
        int actual;
        if(!AllowTransfer||AdminScope||GetWindowThreadProcessId(h,out actual)==0||actual!=pid)return false;
        try{
            int integrity=Integrity(pid);
            if(integrity<0||integrity>=0x3000)return false;
            var caption=Caption(h);
            if(!caption.EndsWith(" - Google Chrome",StringComparison.OrdinalIgnoreCase))return false;
            var frame=AutomationElement.FromHandle(h);
            var walker=TreeWalker.ControlViewWalker;
            var pane=walker.GetFirstChild(frame);
            for(int i=0;i<6&&pane!=null;i++,pane=walker.GetNextSibling(pane)){
                var c=pane.Current;
                if(c.ProcessId!=pid||c.ControlType!=ControlType.Pane||!c.Name.StartsWith(caption,StringComparison.Ordinal))continue;
                var suffix=c.Name.Substring(caption.Length).Trim();
                if(System.Text.RegularExpressions.Regex.IsMatch(suffix,@"^[（(](无痕|隐身|Incognito)[)）]$",System.Text.RegularExpressions.RegexOptions.IgnoreCase))
                    return Caption(h)==caption;
            }
        }catch(Exception){return false;}
        return false;
    }
    static readonly Dictionary<string,Item> browserTabs=new Dictionary<string,Item>();
    static object BrowserTree(string action,string key,string filter){
        if(!AllowTransfer||AdminScope||Dialog)throw new InvalidOperationException("需要普通权限的浏览器主窗口");
        if(action=="tab_switch"){
            Item saved;
            if(!browserTabs.TryGetValue(key??"",out saved))throw new InvalidOperationException("标签引用已过期");
            browserTabs.Clear();
            refs.Clear();
            Verify(saved);
            var tab=saved.node;
            var selection=Pattern(tab,SelectionItemPattern.Pattern) as SelectionItemPattern;
            if(selection==null || !tab.Current.IsEnabled || tab.Current.Name!=saved.name || tab.Current.ControlType!=ControlType.TabItem)
                throw new InvalidOperationException("标签引用已过期");
            for(var parent=TreeWalker.ControlViewWalker.GetParent(tab);parent!=null&&!Automation.Compare(parent,root);parent=TreeWalker.ControlViewWalker.GetParent(parent))
                if(parent.Current.ControlType==ControlType.Document)throw new InvalidOperationException("标签引用已过期");
            expectedFocus=null;
            BeforeControl();
            selection.Select();
            for(int i=0;i<15&&!selection.Current.IsSelected;i++)Thread.Sleep(60);
            if(!selection.Current.IsSelected)throw new InvalidOperationException("标签切换结果待核对");
            Thread.Sleep(180);
            ReadyForInput();
            title=Caption(hwnd);
            Check();
            CheckPermission();
            return new {updatedTitle=title,view=new {items=new object[0],dispatched=true,hint="已选中标签，请用 page 重新读取网页"}};
        }
        refs.Clear();
        browserTabs.Clear();
        var walker=TreeWalker.ControlViewWalker;
        var pending=new Queue<AutomationElement>();
        var documents=new List<AutomationElement>();
        var selectedNames=new List<string>();
        var tabs=new List<object>();
        pending.Enqueue(root);
        int visited=0;
        while(pending.Count>0&&visited++<700){
            var node=pending.Dequeue();
            try{
                var c=node.Current;
                if(c.IsPassword)continue;
                if(c.ControlType==ControlType.Document){
                    if(!c.IsOffscreen&&!c.BoundingRectangle.IsEmpty)documents.Add(node);
                    continue;
                }
                if(c.ControlType==ControlType.TabItem){
                    if(!c.IsEnabled)continue;
                    var selection=Pattern(node,SelectionItemPattern.Pattern) as SelectionItemPattern;
                    if(selection==null)continue;
                    if(action=="page"){
                        if(selection.Current.IsSelected)selectedNames.Add(c.Name);
                        continue;
                    }
                    if(tabs.Count>=80)continue;
                    string token=Guid.NewGuid().ToString("N").Substring(0,12);
                    browserTabs[token]=new Item{node=node,name=c.Name};
                    tabs.Add(new {@ref=token,role="TabItem",name=Clip(c.Name,160),selected=selection.Current.IsSelected,actions=new string[]{"tab_switch"}});
                    continue;
                }
                for(var child=walker.GetFirstChild(node);child!=null&&pending.Count+visited<701;child=walker.GetNextSibling(child))
                    pending.Enqueue(child);
            }catch(ElementNotAvailableException){}
        }
        Check();
        ReadyForInput();
        if(action=="tabs")return new {items=tabs,truncated=tabs.Count>=80||visited>=700,
            hint=tabs.Count==0?"浏览器未暴露标签栏，请改用窗口观察或截图":"使用 tab_switch 加当前标签 ref 切换"};
        // Edge may expose the previously active document as visible even
        // after tab selection. Only disambiguate by an exact, selected tab.
        if(documents.Count>1&&selectedNames.Count==1&&!String.IsNullOrWhiteSpace(selectedNames[0])&&
           pending.Count==0&&visited<700&&title.StartsWith(selectedNames[0],StringComparison.Ordinal)){
            documents.RemoveAll(delegate(AutomationElement doc){return doc.Current.Name!=selectedNames[0];});
        }
        if(documents.Count!=1)return new {items=new object[0],error="无法唯一识别活动网页，请用窗口观察或截图",dispatched=false};
        var document=documents[0];
        if(document.FindFirst(TreeScope.Descendants,new PropertyCondition(AutomationElement.IsPasswordProperty,true))!=null)
            throw new InvalidOperationException("敏感窗口需要用户手动处理，已暂停");
        query=filter??"";
        return Observe(null,false,document);
    }
}
