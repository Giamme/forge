// The pages a server draws: who shows each of them is found in the words of each framework, a walkthrough ends at the
// page one gets to see, and a change in a part of a page is felt where that page is asked for.
import { describe, expect, it } from 'vitest'
import { deskOf, feltIn, linksIn, readProject, waysOf } from './read-project.js'

const desk = await deskOf()

const RAILS = {
  'config/routes.rb': "Rails.application.routes.draw do\n  resources :orders, only: [:index, :show, :create]\nend\n",
  'app/controllers/orders_controller.rb': `class OrdersController < ApplicationController
  before_action :set_order, only: :show

  def index
    @orders = Order.recent
  end

  def show; end

  def create
    @order = Order.new(params)
    if @order.save
      OrderMailer.sent(@order).deliver_later
      redirect_to @order
    else
      render :new
    end
  end

  private

  def set_order
    @order = Order.find(params[:id])
  end
end
`,
  'db/schema.rb': 'ActiveRecord::Schema.define do\n  create_table "orders" do |t|\n    t.integer "sum"\n  end\nend\n',
  'app/models/order.rb': 'class Order < ApplicationRecord\n  def self.recent\n    where(open: true).order(:sum)\n  end\nend\n',
  'app/mailers/order_mailer.rb': 'class OrderMailer < ApplicationMailer\n  def sent(order)\n    mail(to: order.email)\n  end\nend\n',
  'app/views/orders/index.html.haml': "%h1= t('.title')\n= render @orders\n",
  'app/views/orders/show.html.erb': "<%= render 'shared/head', title: @order.name %>\n<%= render @order %>\n",
  'app/views/orders/new.html.erb': "<%= render 'form' %>\n",
  'app/views/orders/_form.html.erb': '<%= form_with model: Order.new do |form| %><% end %>\n',
  'app/views/orders/_order.html.erb': '<p><%= order.sum %></p>\n',
  'app/views/orders/_old.html.erb': '<p>Order</p>\n',
  'app/views/shared/_head.html.erb': '<h1><%= title %></h1>\n',
  'app/views/order_mailer/sent.html.erb': '<p>Thank you</p>\n',
  'app/views/order_mailer/sent.text.erb': 'Thank you\n',
}
const LARAVEL = {
  'composer.json': '{ "autoload": { "psr-4": { "App\\\\": "app/" } } }',
  'routes/web.php': "<?php\nuse App\\Http\\Controllers\\OrderController;\nRoute::get('/orders', [OrderController::class, 'index']);\nRoute::view('/about', 'about');\n",
  'app/Http/Controllers/OrderController.php': "<?php\nnamespace App\\Http\\Controllers;\nuse App\\Models\\Order;\nclass OrderController\n{\n    public function index()\n    {\n        return view('orders.index', [\n            'orders' => Order::all(),\n        ]);\n    }\n}\n",
  'app/Models/Order.php': '<?php\nnamespace App\\Models;\nclass Order extends Model\n{\n}\n',
  'database/migrations/1_orders.php': "<?php\nSchema::create('orders', function (Blueprint $table) {\n});\n",
  'app/Livewire/OrderForm.php': "<?php\nnamespace App\\Livewire;\nclass OrderForm extends Component\n{\n    public function render()\n    {\n        return view('livewire.order-form');\n    }\n}\n",
  'resources/views/about.blade.php': '<x-layout>About</x-layout>\n',
  'resources/views/orders/index.blade.php': "@extends('layouts.app')\n@include('orders.row')\n<livewire:order-form />\n{{-- @include('orders.old') --}}\n",
  'resources/views/orders/row.blade.php': '<x-ui.card />\n',
  'resources/views/orders/old.blade.php': '',
  'resources/views/layouts/app.blade.php': '',
  'resources/views/components/layout.blade.php': '',
  'resources/views/components/ui/card.blade.php': '',
  'resources/views/livewire/order-form.blade.php': '',
}

describe('who shows a page that a server draws', () => {
  it.each([
    [
      'Rails: by the name of what answers, by what is written, and the part that is called as what it is given',
      RAILS,
      [
        'app/controllers/orders_controller.rb -> app/mailers/order_mailer.rb',
        'app/controllers/orders_controller.rb -> app/models/order.rb',
        'app/controllers/orders_controller.rb -> app/views/orders/index.html.haml',
        'app/controllers/orders_controller.rb -> app/views/orders/new.html.erb',
        'app/controllers/orders_controller.rb -> app/views/orders/show.html.erb',
        'app/mailers/order_mailer.rb -> app/views/order_mailer/sent.html.erb',
        'app/mailers/order_mailer.rb -> app/views/order_mailer/sent.text.erb',
        'app/views/orders/_form.html.erb -> app/models/order.rb',
        'app/views/orders/index.html.haml -> app/views/orders/_order.html.erb',
        'app/views/orders/new.html.erb -> app/views/orders/_form.html.erb',
        'app/views/orders/show.html.erb -> app/views/orders/_order.html.erb',
        'app/views/orders/show.html.erb -> app/views/shared/_head.html.erb',
        'config/routes.rb -> app/controllers/orders_controller.rb',
      ],
    ],
    [
      'Rails: the page of what a controller has from the one it is made after, and the layout it names',
      {
        'app/controllers/admin/base_controller.rb': "class Admin::BaseController < ApplicationController\n  layout 'admin'\nend\n",
        'app/controllers/admin/tags_controller.rb': 'module Admin\n  class TagsController < BaseController\n    def index; end\n  end\nend\n',
        'app/views/admin/tags/index.html.erb': "<%= vite_typescript_tag 'tags.ts' %>\n",
        'app/views/admin/tags/edit.html.erb': "<%= render(@tag ? 'on' : 'off') %>\n",
        'app/views/admin/tags/_on.html.erb': '',
        'app/views/admin/tags/_off.html.erb': '',
        'app/views/layouts/admin.html.erb': '',
        'app/javascript/entrypoints/tags.ts': '',
      },
      [
        'app/controllers/admin/base_controller.rb -> app/views/layouts/admin.html.erb',
        'app/controllers/admin/tags_controller.rb -> app/controllers/admin/base_controller.rb',
        'app/controllers/admin/tags_controller.rb -> app/views/admin/tags/edit.html.erb',
        'app/controllers/admin/tags_controller.rb -> app/views/admin/tags/index.html.erb',
        'app/views/admin/tags/edit.html.erb -> app/views/admin/tags/_off.html.erb',
        'app/views/admin/tags/edit.html.erb -> app/views/admin/tags/_on.html.erb',
        'app/views/admin/tags/index.html.erb -> app/javascript/entrypoints/tags.ts',
      ],
    ],
    [
      'Laravel: by dots, its components with their class, and nothing a comment says',
      LARAVEL,
      [
        'app/Http/Controllers/OrderController.php -> app/Models/Order.php',
        'app/Http/Controllers/OrderController.php -> resources/views/orders/index.blade.php',
        'app/Livewire/OrderForm.php -> resources/views/livewire/order-form.blade.php',
        'resources/views/about.blade.php -> resources/views/components/layout.blade.php',
        'resources/views/orders/index.blade.php -> app/Livewire/OrderForm.php',
        'resources/views/orders/index.blade.php -> resources/views/layouts/app.blade.php',
        'resources/views/orders/index.blade.php -> resources/views/orders/row.blade.php',
        'resources/views/orders/row.blade.php -> resources/views/components/ui/card.blade.php',
        'routes/web.php -> app/Http/Controllers/OrderController.php',
        'routes/web.php -> resources/views/about.blade.php',
      ],
    ],
    [
      'Symfony: by paths, each form of one, and what Twig puts together',
      {
        'src/Controller/BlogController.php': "<?php\nnamespace App\\Controller;\nclass BlogController\n{\n    public function index(string $_format)\n    {\n        return $this->render('blog/index.'.$_format.'.twig');\n    }\n    public function show()\n    {\n        return $this->render('blog/show.html.twig');\n    }\n}\n",
        'templates/base.html.twig': "{{ include('parts/foot.html.twig') }}\n",
        'templates/parts/foot.html.twig': '',
        'templates/blog/index.html.twig': "{% extends 'base.html.twig' %}\n",
        'templates/blog/index.xml.twig': '',
        'templates/blog/show.html.twig': "{% extends 'base.html.twig' %}\n{# {% include 'blog/old.html.twig' %} #}\n<twig:Like />\n",
        'templates/blog/old.html.twig': '',
        'templates/components/Like.html.twig': '',
      },
      [
        'src/Controller/BlogController.php -> templates/blog/index.html.twig',
        'src/Controller/BlogController.php -> templates/blog/index.xml.twig',
        'src/Controller/BlogController.php -> templates/blog/show.html.twig',
        'templates/base.html.twig -> templates/parts/foot.html.twig',
        'templates/blog/index.html.twig -> templates/base.html.twig',
        'templates/blog/show.html.twig -> templates/base.html.twig',
        'templates/blog/show.html.twig -> templates/components/Like.html.twig',
      ],
    ],
    [
      'WordPress: the parts of a theme',
      { 'theme/index.php': "<?php\nget_header();\nget_template_part( 'parts/content', 'page' );\nget_footer( 'shop' );\n", 'theme/header.php': '<?php\n', 'theme/footer-shop.php': '<?php\n', 'theme/footer.php': '<?php\n', 'theme/parts/content-page.php': '<?php\n', 'theme/parts/content.php': '<?php\n' },
      ['theme/index.php -> theme/footer-shop.php', 'theme/index.php -> theme/header.php', 'theme/index.php -> theme/parts/content-page.php'],
    ],
    [
      'Django: over a class or in a call, with the tags and the files a page brings; Jinja beside it',
      {
        'shop/views.py': "from django.views.generic import ListView\nclass Orders(ListView):\n    template_name = 'orders/list.html'\ndef home(request):\n    return render(request, 'home.html')\n",
        'shop/templatetags/money.py': '',
        'shop/static/shop/list.js': '',
        'shop/templates/orders/list.html': "{% extends 'base.html' %}\n{% load i18n money %}\n<script src=\"{% static 'shop/list.js' %}\"></script>\n{# {% include 'orders/old.html' %} #}\n",
        'shop/templates/orders/old.html': '',
        'shop/templates/base.html': '',
        'shop/templates/home.html': '',
        'mail/app.py': "render_template('mail/sent.j2')\n",
        'mail/templates/mail/sent.j2': "{% from 'mail/parts.j2' import foot %}\n",
        'mail/templates/mail/parts.j2': '',
        'admin/templates/admin/date.html': "{% include 'forms/date.html' %}\n",
        'admin/jinja2/admin/date.html': "{% include 'forms/date.html' %}\n",
        'core/templates/forms/date.html': '',
        'core/jinja2/forms/date.html': '',
      },
      [
        'admin/jinja2/admin/date.html -> core/jinja2/forms/date.html',
        'admin/templates/admin/date.html -> core/templates/forms/date.html',
        'mail/app.py -> mail/templates/mail/sent.j2',
        'mail/templates/mail/sent.j2 -> mail/templates/mail/parts.j2',
        'shop/templates/orders/list.html -> shop/static/shop/list.js',
        'shop/templates/orders/list.html -> shop/templates/base.html',
        'shop/templates/orders/list.html -> shop/templatetags/money.py',
        'shop/views.py -> shop/templates/home.html',
        'shop/views.py -> shop/templates/orders/list.html',
      ],
    ],
    [
      'Spring: Thymeleaf and JSP',
      {
        'src/main/java/shop/OrderController.java': 'package shop;\n@Controller\nclass OrderController {\n  private static final String FORM = "orders/form";\n  @GetMapping("/orders/new")\n  String form() { return FORM; }\n  @GetMapping("/orders")\n  ModelAndView list() { return new ModelAndView("orders/list"); }\n}\n',
        'src/main/resources/templates/orders/form.html': '<html th:replace="~{fragments/layout :: layout(~{::body})}"></html>\n',
        'src/main/resources/templates/fragments/layout.html': '',
        'src/main/webapp/WEB-INF/jsp/orders/list.jsp': '<%@ include file="../head.jspf" %>\n<%-- <%@ include file="../old.jspf" %> --%>\n',
        'src/main/webapp/WEB-INF/jsp/head.jspf': '',
        'src/main/webapp/WEB-INF/jsp/old.jspf': '',
      },
      [
        'src/main/java/shop/OrderController.java -> src/main/resources/templates/orders/form.html',
        'src/main/java/shop/OrderController.java -> src/main/webapp/WEB-INF/jsp/orders/list.jsp',
        'src/main/resources/templates/orders/form.html -> src/main/resources/templates/fragments/layout.html',
        'src/main/webapp/WEB-INF/jsp/orders/list.jsp -> src/main/webapp/WEB-INF/jsp/head.jspf',
      ],
    ],
    [
      'ASP.NET: by the name of the action, and what a page says of others',
      {
        'Web/Controllers/OrderController.cs': 'namespace Shop.Web;\npublic class OrderController : Controller\n{\n    public IActionResult Index() => View();\n    public async Task<IActionResult> Edit(int id) { return View("Form"); }\n}\n',
        'Web/Views/Order/Index.cshtml': '@{ Layout = "_Layout"; }\n<partial name="_Row" />\n@await Component.InvokeAsync("Cart")\n',
        'Web/Views/Order/Form.cshtml': '',
        'Web/Views/Order/_Row.cshtml': '',
        'Web/Views/Order/Old.cshtml': '',
        'Web/Views/Shared/_Layout.cshtml': '',
        'Web/Views/Shared/Components/Cart/Default.cshtml': '',
      },
      [
        'Web/Controllers/OrderController.cs -> Web/Views/Order/Form.cshtml',
        'Web/Controllers/OrderController.cs -> Web/Views/Order/Index.cshtml',
        'Web/Views/Order/Index.cshtml -> Web/Views/Order/_Row.cshtml',
        'Web/Views/Order/Index.cshtml -> Web/Views/Shared/Components/Cart/Default.cshtml',
        'Web/Views/Order/Index.cshtml -> Web/Views/Shared/_Layout.cshtml',
      ],
    ],
    [
      'Express: Pug, EJS and Handlebars',
      {
        'app.js': "app.get('/', (req, res) => res.render('home'))\napp.get('/orders', (req, res) => res.render('orders/list'))\napp.get('/mail', (req, res) => res.render('mail'))\n",
        'views/home.pug': 'extends layout\n//- include old\nblock content\n  include parts/head\n',
        'views/layout.pug': '',
        'views/old.pug': '',
        'views/parts/head.pug': '',
        'views/orders/list.ejs': "<%- include('../parts/row', { order }) %>\n",
        'views/parts/row.ejs': '',
        'views/mail.hbs': '{{> foot}}\n{{!-- {{> old}} --}}\n',
        'views/partials/foot.hbs': '',
      },
      ['app.js -> views/home.pug', 'app.js -> views/mail.hbs', 'app.js -> views/orders/list.ejs', 'views/home.pug -> views/layout.pug', 'views/home.pug -> views/parts/head.pug', 'views/mail.hbs -> views/partials/foot.hbs', 'views/orders/list.ejs -> views/parts/row.ejs'],
    ],
    [
      'Go: by its file, or by a name of its own',
      {
        'go.mod': 'module x.com/shop',
        'web/home.go': 'package web\nconst tplHome templates.TplName = "home/index"\nfunc Home(ctx *Context) { ctx.HTML(200, tplHome) }\nfunc About(w http.ResponseWriter) { template.ParseFiles("templates/about.html") }\n',
        'templates/home/index.tmpl': '{{template "base/head" .}}\n{{/* {{template "base/old" .}} */}}\n',
        'templates/base/head.tmpl': '',
        'templates/base/old.tmpl': '',
        'templates/about.html': '',
      },
      ['templates/home/index.tmpl -> templates/base/head.tmpl', 'web/home.go -> templates/about.html', 'web/home.go -> templates/home/index.tmpl'],
    ],
    [
      'Phoenix: a controller, a live page, and a folder that is taken in',
      {
        'lib/web/controllers/order_controller.ex': 'defmodule Web.OrderController do\n  def index(conn, _), do: render(conn, :index)\nend\n',
        'lib/web/controllers/order_html.ex': 'defmodule Web.OrderHTML do\n  embed_templates "order_html/*"\nend\n',
        'lib/web/controllers/order_html/index.html.heex': '',
        'lib/web/live/cart_live.ex': 'defmodule Web.CartLive do\n  use Web, :live_view\nend\n',
        'lib/web/live/cart_live.html.heex': '',
      },
      ['lib/web/controllers/order_controller.ex -> lib/web/controllers/order_html/index.html.heex', 'lib/web/controllers/order_html.ex -> lib/web/controllers/order_html/index.html.heex', 'lib/web/live/cart_live.ex -> lib/web/live/cart_live.html.heex'],
    ],
  ])('%s', (_, files, links) => expect(linksIn(readProject(files))).toEqual(links))
})

describe('a walkthrough of an address', () => {
  it('ends at the page one gets to see, after what is read and written for it', async () => {
    expect(await waysOf(desk, RAILS)).toEqual({
      'GET /orders': 'OrdersController.index > Order.recent READ orders > orders/index.html.haml',
      'GET /orders/:id': 'OrdersController.show > OrdersController.set_order READ orders > orders/show.html.erb',
      'POST /orders': 'OrdersController.create WRITE orders > OrderMailer.sent > order_mailer/sent.html.erb > order_mailer/sent.text.erb > orders/new.html.erb',
    })
    expect(await waysOf(desk, LARAVEL)).toEqual({ 'GET /orders': 'OrderController.index READ orders > orders/index.blade.php', 'GET /about': 'GET /about > views/about.blade.php' })
  })
  it('knows the page by the name a file gives it, and says what it is', async () => {
    const files = {
      'shop/OrderController.java': 'package shop;\n@Controller\nclass OrderController {\n  private static final String FORM = "orders/form";\n  private static final String OTHER = "orders/other";\n\n  @PostMapping("/orders")\n  String add(Order order) {\n    if (order.wrong()) return FORM;\n    return "redirect:/orders";\n  }\n}\n',
      'templates/orders/form.html': '<form></form>\n',
      'templates/orders/other.html': '',
      'shop/views.py': "class Orders(ListView):\n    template_name = 'orders/list.html'\n\n    def get(self, request):\n        return super().get(request)\n",
      'shop/urls.py': "from .views import Orders\nurlpatterns = [path('orders/', Orders.as_view())]\n",
      'shop/templates/orders/list.html': '',
      'web/home.go': 'package web\n\nconst (\n\ttplHome templates.TplName = "home"\n\ttplHelp templates.TplName = "help"\n)\n\nfunc Home(ctx *Context) {\n\tctx.HTML(200, tplHome)\n}\n\nfunc Routes(m *Router) {\n\tm.Get("/home", Home)\n}\n',
      'templates/home.tmpl': '',
      'templates/help.tmpl': '',
    }
    expect(await waysOf(desk, files)).toMatchObject({
      'POST /orders': 'OrderController.add > orders/form.html',
      '/orders/': expect.stringMatching(/> orders\/list\.html$/),
      'GET /home': expect.stringMatching(/Home > templates\/home\.tmpl$/),
    })
  })
})

describe('a page that more than one function shows', () => {
  it('is where each of them ends', async () => {
    const files = {
      'package.json': '{"dependencies":{"express":"4"}}',
      'app.js': "import * as orders from './orders.js'\napp.get('/orders/new', orders.begin)\napp.post('/orders', orders.add)\n",
      'orders.js': "export function begin(req, res) {\n  res.render('orders/form')\n}\nexport function add(req, res) {\n  if (!req.body) return res.render('orders/form')\n  res.render('orders/done')\n}\n",
      'views/orders/form.pug': 'form\n',
      'views/orders/done.pug': 'p\n',
      'Shop/Controllers/AccountController.cs': 'public class AccountController : Controller\n{\n    [HttpGet]\n    public IActionResult Login()\n    {\n        return View();\n    }\n\n    [HttpPost]\n    [ValidateAntiForgeryToken]\n    public async Task<IActionResult> Login(Login login)\n    {\n        return View(login);\n    }\n}\n',
      'Shop/Views/Account/Login.cshtml': '<form></form>\n',
      'shop/urls.py': "from . import views\nurlpatterns = [\n    path('carts/new/', views.begin),\n    path('carts/', views.change),\n]\n",
      'shop/views.py': "def begin(request):\n    return render(request, 'carts/form.html')\n\ndef change(request):\n    return render(request, 'carts/form.html', {'cart': 1})\n",
      'shop/templates/carts/form.html': '',
    }
    expect(await waysOf(desk, files)).toMatchObject({
      'GET /orders/new': 'GET /orders/new > begin > orders/form.pug',
      'POST /orders': 'POST /orders > add > orders/form.pug > orders/done.pug',
      'GET /Account/Login': 'AccountController.Login > Account/Login.cshtml',
      'POST /Account/Login': 'AccountController.Login > Account/Login.cshtml',
      '/carts/new/': '/carts/new/ > begin > carts/form.html',
      '/carts/': '/carts/ > change > carts/form.html',
    })
  })
})

describe('a change in a page', () => {
  it('is felt in every address that shows it, over what puts the page together', async () => {
    expect(await feltIn(desk, RAILS, 'app/views/orders/_order.html.erb', '<p>', '<p class="sum">')).toEqual({
      'GET /orders': 'OrdersController.index > orders/index.html.haml > orders/_order.html.erb',
      'GET /orders/:id': 'OrdersController.show > orders/show.html.erb > orders/_order.html.erb',
    })
    expect(await feltIn(desk, RAILS, 'app/views/orders/_form.html.erb', 'do |form|', 'do |f|')).toEqual({ 'POST /orders': 'OrdersController.create > orders/new.html.erb > orders/_form.html.erb' })
    expect(await feltIn(desk, LARAVEL, 'resources/views/components/ui/card.blade.php', '', '<main>')).toEqual({ 'GET /orders': 'OrderController.index > orders/index.blade.php > orders/row.blade.php > ui/card.blade.php' })
    // A part that no page shows is felt by nobody.
    expect(await feltIn(desk, RAILS, 'app/views/orders/_old.html.erb', 'Order', 'Orders')).toEqual({})
  })
})
